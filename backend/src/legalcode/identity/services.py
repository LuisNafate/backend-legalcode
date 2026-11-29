import hashlib
import hmac
import json
import uuid
from dataclasses import dataclass

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, connection, transaction

REGISTRATION_SCOPE = "identity.registration"
VERIFICATION_EVENT_TYPE = "identity.registration.email_verification_requested"


class IdentityServiceError(Exception):
    def __init__(self, code, detail, http_status):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.http_status = http_status


class RegistrationConfigurationError(IdentityServiceError):
    def __init__(
        self, detail="La configuración vigente de registro no es única o está incompleta."
    ):
        super().__init__("REGISTRATION_CONFIGURATION_INVALID", detail, 503)


class RegistrationValidationError(IdentityServiceError):
    def __init__(self, code, detail):
        super().__init__(code, detail, 422)


class RegistrationConflictError(IdentityServiceError):
    def __init__(self, code, detail):
        super().__init__(code, detail, 409)


@dataclass(frozen=True)
class RegistrationResult:
    account_uuid: uuid.UUID
    replayed: bool = False


def _rows_as_dicts(cursor):
    columns = [column.name for column in cursor.description]
    return [dict(zip(columns, row, strict=True)) for row in cursor.fetchall()]


def get_registration_options():
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT public_uuid AS document_uuid, doc_type AS type, version, url, effective_from, id
            FROM legal_document
            WHERE effective_from <= statement_timestamp()
              AND (effective_to IS NULL OR effective_to > statement_timestamp())
            ORDER BY doc_type, effective_from DESC, id DESC
            """
        )
        documents = _rows_as_dicts(cursor)

        terms = [document for document in documents if document["type"] == "TERMS"]
        notices = [document for document in documents if document["type"] == "PRIVACY_NOTICE"]
        if len(terms) != 1 or len(notices) != 1:
            raise RegistrationConfigurationError()

        notice_id = notices[0]["id"]
        cursor.execute(
            """
            SELECT public_uuid AS purpose_uuid, code, description, purpose_type AS type
            FROM processing_purpose
            WHERE legal_document_id = %s
            ORDER BY CASE purpose_type WHEN 'REQUIRED' THEN 0 ELSE 1 END, code, id
            """,
            [notice_id],
        )
        purposes = _rows_as_dicts(cursor)
        if not purposes or not any(item["type"] == "REQUIRED" for item in purposes):
            raise RegistrationConfigurationError("No hay finalidades obligatorias vigentes.")

    for document in (*terms, *notices):
        document.pop("id")
    return {"terms": terms[0], "privacy_notice": notices[0], "purposes": purposes}


def _canonical_request(data):
    canonical = {
        "declares_legal_age": data["declares_legal_age"],
        "email": data["email"].strip().casefold(),
        "full_name": data["full_name"].strip(),
        "password": data.get("password"),
        "purposes": sorted(
            (
                {"granted": item["granted"], "purpose_uuid": str(item["purpose_uuid"])}
                for item in data["purposes"]
            ),
            key=lambda item: item["purpose_uuid"],
        ),
        "terms_document_uuid": str(data["terms_document_uuid"]),
    }
    if "google_subject" in data:
        canonical["google_subject"] = data["google_subject"]
    return json.dumps(canonical, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()


def _hmac_for(canonical_request, key_version):
    try:
        secret = settings.IDEMPOTENCY_HMAC_KEYS[key_version]
    except KeyError as exc:
        raise RegistrationConfigurationError("Falta una versión HMAC todavía vigente.") from exc
    secret_bytes = str(secret).encode()
    if len(secret_bytes) < 32:
        raise RegistrationConfigurationError("La clave HMAC debe contener al menos 32 bytes.")
    return hmac.new(secret_bytes, canonical_request, hashlib.sha256).digest()


def _reserve_or_replay(
    cursor, idempotency_key, canonical_request, *, scope=REGISTRATION_SCOPE, success_status=201
):
    key_hash = hashlib.sha256(idempotency_key.encode()).digest()
    active_version = settings.IDEMPOTENCY_ACTIVE_HMAC_KEY_VERSION
    active_hmac = _hmac_for(canonical_request, active_version)
    cursor.execute(
        """
        INSERT INTO idempotency_record AS stored
            (scope, key_hash, request_hmac, hmac_key_version)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (scope, key_hash) DO UPDATE
        SET request_hmac = EXCLUDED.request_hmac,
            hmac_key_version = EXCLUDED.hmac_key_version,
            status = 'PROCESSING',
            resource_public_uuid = NULL,
            http_status = NULL,
            error_code = NULL,
            created_at = statement_timestamp(),
            expires_at = statement_timestamp() + interval '168 hours'
        WHERE stored.expires_at <= statement_timestamp()
        RETURNING request_hmac, hmac_key_version
        """,
        [scope, key_hash, active_hmac, active_version],
    )
    if cursor.fetchone() is not None:
        return key_hash, None

    cursor.execute(
        """
        SELECT request_hmac, hmac_key_version, status, resource_public_uuid,
               http_status, error_code
        FROM idempotency_record
        WHERE scope = %s AND key_hash = %s
        FOR UPDATE
        """,
        [scope, key_hash],
    )
    stored = cursor.fetchone()
    if stored is None:
        raise RegistrationConflictError(
            "IDEMPOTENCY_IN_PROGRESS", "No fue posible adquirir la llave; vuelve a intentar."
        )
    stored_hmac, stored_version, status, resource_uuid, http_status, error_code = stored
    expected_hmac = _hmac_for(canonical_request, stored_version)
    if not hmac.compare_digest(bytes(stored_hmac), expected_hmac):
        raise RegistrationConflictError(
            "IDEMPOTENCY_KEY_REUSED", "La llave ya se utilizó con una solicitud distinta."
        )
    if status == "COMPLETED" and http_status == success_status and resource_uuid:
        return key_hash, RegistrationResult(resource_uuid, replayed=True)
    if status == "FAILED":
        raise IdentityServiceError(
            error_code, "La solicitud ya produjo un rechazo estable.", http_status
        )
    raise RegistrationConflictError(
        "IDEMPOTENCY_IN_PROGRESS", "La solicitud con esta llave sigue en proceso."
    )


def _single_current_document(cursor, document_type):
    cursor.execute(
        """
        SELECT id, public_uuid
        FROM legal_document
        WHERE doc_type = %s
          AND effective_from <= statement_timestamp()
          AND (effective_to IS NULL OR effective_to > statement_timestamp())
        ORDER BY effective_from DESC, id DESC
        LIMIT 2
        """,
        [document_type],
    )
    rows = cursor.fetchall()
    if len(rows) != 1:
        raise RegistrationConfigurationError()
    return rows[0]


def _create_registration(cursor, data, key_hash):
    terms_id, terms_uuid = _single_current_document(cursor, "TERMS")
    notice_id, _ = _single_current_document(cursor, "PRIVACY_NOTICE")
    if data["terms_document_uuid"] != terms_uuid:
        raise RegistrationValidationError(
            "TERMS_NOT_CURRENT", "Debes aceptar la versión vigente de los Términos."
        )

    cursor.execute(
        """
        SELECT id, public_uuid, purpose_type
        FROM processing_purpose
        WHERE legal_document_id = %s
        """,
        [notice_id],
    )
    purpose_rows = cursor.fetchall()
    purposes_by_uuid = {row[1]: (row[0], row[2]) for row in purpose_rows}
    decisions = {item["purpose_uuid"]: item["granted"] for item in data["purposes"]}
    if set(decisions) - set(purposes_by_uuid):
        raise RegistrationValidationError(
            "PURPOSE_NOT_CURRENT", "La solicitud contiene una finalidad no vigente."
        )
    missing_required = [
        purpose_uuid
        for purpose_uuid, (_, purpose_type) in purposes_by_uuid.items()
        if purpose_type == "REQUIRED" and decisions.get(purpose_uuid) is not True
    ]
    if missing_required:
        raise RegistrationValidationError(
            "REQUIRED_PURPOSE_NOT_GRANTED", "Debes aceptar todas las finalidades obligatorias."
        )

    account_uuid = uuid.uuid4()
    google_subject = data.get("google_subject")
    cursor.execute(
        """
        INSERT INTO user_account
            (public_uuid, email, full_name, password_hash, adult_declared_at, status,
             email_verified_at)
        VALUES (%s, %s, %s, %s, statement_timestamp(), %s,
                CASE WHEN %s THEN statement_timestamp() END)
        RETURNING id
        """,
        [
            account_uuid,
            data["email"].strip().casefold(),
            data["full_name"].strip(),
            make_password(data.get("password")),
            "ACTIVE" if google_subject else "INACTIVE",
            bool(google_subject),
        ],
    )
    account_id = cursor.fetchone()[0]
    cursor.execute(
        "INSERT INTO auth_identity (user_id, provider, provider_subject) VALUES (%s, %s, %s)",
        [account_id, "GOOGLE" if google_subject else "LOCAL", google_subject or str(account_uuid)],
    )
    cursor.execute(
        """
        INSERT INTO user_role (user_id, role_id)
        SELECT %s, id FROM role WHERE code = 'USER'
        """,
        [account_id],
    )
    if cursor.rowcount != 1:
        raise RegistrationConfigurationError("No existe el rol USER.")
    cursor.execute(
        """
        INSERT INTO document_acceptance (user_id, legal_document_id, accepted_at)
        VALUES (%s, %s, statement_timestamp())
        """,
        [account_id, terms_id],
    )
    granted_ids = [
        purposes_by_uuid[purpose_uuid][0]
        for purpose_uuid, granted in decisions.items()
        if granted
    ]
    cursor.executemany(
        """
        INSERT INTO consent (user_id, purpose_id, channel, granted_at)
        VALUES (%s, %s, 'SIGNUP', statement_timestamp())
        """,
        [(account_id, purpose_id) for purpose_id in granted_ids],
    )
    if not google_subject:
        cursor.execute(
            """
            INSERT INTO outbox_event (event_uuid, event_type, aggregate_uuid)
            VALUES (%s, %s, %s)
            """,
            [uuid.uuid4(), VERIFICATION_EVENT_TYPE, account_uuid],
        )
    cursor.execute(
        """
        UPDATE idempotency_record
        SET status = 'COMPLETED', resource_public_uuid = %s, http_status = 201
        WHERE scope = %s AND key_hash = %s AND status = 'PROCESSING'
        """,
        [account_uuid, REGISTRATION_SCOPE, key_hash],
    )
    if cursor.rowcount != 1:
        raise RegistrationConflictError(
            "IDEMPOTENCY_IN_PROGRESS", "La reserva de idempotencia dejó de ser válida."
        )
    return RegistrationResult(account_uuid)


def register_account(data, idempotency_key):
    canonical_request = _canonical_request(data)
    try:
        with transaction.atomic():
            with connection.cursor() as cursor:
                key_hash, replay = _reserve_or_replay(
                    cursor, idempotency_key, canonical_request
                )
                if replay:
                    return replay
                return _create_registration(cursor, data, key_hash)
    except IntegrityError as exc:
        constraint = getattr(getattr(exc, "__cause__", None), "diag", None)
        if getattr(constraint, "constraint_name", None) in {
            "user_account_email_key", "auth_identity_provider_provider_subject_key"
        }:
            raise RegistrationConflictError(
                "EMAIL_ALREADY_REGISTERED", "Ya existe una cuenta con ese correo."
            ) from exc
        raise
