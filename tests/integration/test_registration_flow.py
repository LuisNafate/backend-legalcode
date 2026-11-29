import os
import threading
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

from disposable_database import assert_connected_to_disposable, database_options

RUN_DB_INTEGRATION = os.getenv("LEGALCODE_RUN_DB_INTEGRATION") == "1"


@unittest.skipUnless(
    RUN_DB_INTEGRATION,
    "define LEGALCODE_RUN_DB_INTEGRATION=1 y POSTGRES_DB=legalcode_test_* migrada",
)
class RegistrationFlowIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "legalcode.settings.development")
        os.environ.setdefault("DJANGO_ALLOWED_HOSTS", "testserver,127.0.0.1,localhost")
        os.environ.setdefault(
            "IDEMPOTENCY_HMAC_KEY", "integration-test-hmac-key-at-least-32-bytes"
        )

        import django
        import psycopg

        cls.database_options = database_options()
        django.setup()
        from django.db import connection

        cls.psycopg = psycopg
        with psycopg.connect(**cls.database_options) as database, database.cursor() as cursor:
            assert_connected_to_disposable(cursor, cls.database_options["dbname"])
        with connection.cursor() as cursor:
            assert_connected_to_disposable(cursor, cls.database_options["dbname"])

    def setUp(self):
        # La evidencia (cuentas, aceptaciones, consentimientos, documentos y finalidades) es de
        # solo inserción: cada prueba publica su propia versión vigente y cierra las anteriores.
        self.terms_uuid = uuid.uuid4()
        self.notice_uuid = uuid.uuid4()
        self.required_purpose_uuid = uuid.uuid4()
        self.optional_purpose_uuid = uuid.uuid4()
        version = f"it{uuid.uuid4().hex[:8]}"
        self._reset_operational_data()
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "UPDATE legal_document SET effective_to = now() WHERE effective_to IS NULL"
            )
            database.execute(
                """
                INSERT INTO legal_document
                    (public_uuid, doc_type, version, url, sha256, effective_from)
                VALUES (%s, 'TERMS', %s, 'https://example.test/terms', %s, now())
                """,
                (self.terms_uuid, version, "a" * 64),
            )
            notice_id = database.execute(
                """
                INSERT INTO legal_document
                    (public_uuid, doc_type, version, url, sha256, effective_from)
                VALUES (%s, 'PRIVACY_NOTICE', %s, 'https://example.test/privacy', %s, now())
                RETURNING id
                """,
                (self.notice_uuid, version, "b" * 64),
            ).fetchone()[0]
            database.execute(
                """
                INSERT INTO processing_purpose
                    (public_uuid, legal_document_id, code, description, purpose_type)
                VALUES (%s, %s, 'ACCOUNT', 'Crear y administrar la cuenta', 'REQUIRED'),
                       (%s, %s, 'NEWS', 'Enviar novedades', 'OPTIONAL')
                """,
                (
                    self.required_purpose_uuid,
                    notice_id,
                    self.optional_purpose_uuid,
                    notice_id,
                ),
            )

    def tearDown(self):
        self._reset_operational_data()

    def _reset_operational_data(self):
        # Solo tablas operativas: el worker reclama cualquier evento pendiente.
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("DELETE FROM outbox_event")
            database.execute("DELETE FROM idempotency_record")

    def _payload(self, email=None):
        return {
            "email": email or f"registration-{uuid.uuid4()}@example.test",
            "password": "correct-horse-battery-staple",
            "full_name": "Registro Integración",
            "declares_legal_age": True,
            "terms_document_uuid": str(self.terms_uuid),
            "purposes": [
                {"purpose_uuid": str(self.required_purpose_uuid), "granted": True},
                {"purpose_uuid": str(self.optional_purpose_uuid), "granted": False},
            ],
        }

    @staticmethod
    def _post_registration(payload, idempotency_key, barrier=None):
        from django.db import close_old_connections
        from rest_framework.test import APIClient

        close_old_connections()
        if barrier:
            barrier.wait(timeout=10)
        response = APIClient().post(
            "/api/v1/identity/registrations/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY=idempotency_key,
        )
        close_old_connections()
        return response.status_code, response.json(), response.headers

    def test_registration_options_returns_only_current_public_uuids(self):
        from rest_framework.test import APIClient

        response = APIClient().get("/api/v1/identity/registration-options/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["terms"]["document_uuid"], str(self.terms_uuid))
        self.assertNotIn("id", response.json()["terms"])
        self.assertEqual(len(response.json()["purposes"]), 2)

    def test_same_key_concurrently_creates_one_account_and_one_event(self):
        payload = self._payload()
        idempotency_key = f"registration-{uuid.uuid4()}"
        barrier = threading.Barrier(2)

        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(self._post_registration, payload, idempotency_key, barrier)
                for _ in range(2)
            ]
            results = [future.result(timeout=30) for future in futures]

        self.assertEqual([result[0] for result in results], [201, 201])
        account_uuids = {result[1]["account_uuid"] for result in results}
        self.assertEqual(len(account_uuids), 1)
        self.assertEqual(
            sum(result[2].get("Idempotency-Replayed") == "true" for result in results),
            1,
        )

        account_uuid = account_uuids.pop()
        from legalcode.accounts.models import UserAccount

        account = UserAccount.objects.get(public_uuid=account_uuid)
        self.assertTrue(account.check_password(payload["password"]))
        self.assertFalse(UserAccount._meta.managed)
        self.assertEqual(UserAccount._meta.db_table, "user_account")
        with self.psycopg.connect(**self.database_options) as database:
            account_id = database.execute(
                "SELECT id FROM user_account WHERE public_uuid = %s", (account_uuid,)
            ).fetchone()[0]
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM user_account WHERE public_uuid = %s", (account_uuid,)
                ).fetchone()[0],
                1,
            )
            for table in ("auth_identity", "user_role", "document_acceptance", "consent"):
                self.assertEqual(
                    database.execute(
                        f"SELECT count(*) FROM {table} WHERE user_id = %s",  # noqa: S608
                        (account_id,),
                    ).fetchone()[0],
                    1,
                )
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM outbox_event WHERE aggregate_uuid = %s",
                    (account_uuid,),
                ).fetchone()[0],
                1,
            )
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM idempotency_record WHERE scope = 'identity.registration'"
                ).fetchone()[0],
                1,
            )

    def test_worker_uses_event_uuid_as_provider_idempotency_key(self):
        from legalcode.outbox.worker import process_one

        class RecordingProvider:
            def __init__(self):
                self.calls = []

            def send_email_verification(self, **message):
                self.calls.append(message)

        response_status, response_body, _ = self._post_registration(
            self._payload(), f"registration-{uuid.uuid4()}"
        )
        self.assertEqual(response_status, 201)
        provider = RecordingProvider()

        self.assertEqual(process_one(provider), "sent")
        self.assertEqual(process_one(provider), "idle")
        self.assertEqual(len(provider.calls), 1)
        call = provider.calls[0]
        self.assertEqual(call["idempotency_key"], str(call["event_uuid"]))
        self.assertEqual(str(call["account_uuid"]), response_body["account_uuid"])
        with self.psycopg.connect(**self.database_options) as database:
            status = database.execute(
                "SELECT status FROM outbox_event WHERE event_uuid = %s", (call["event_uuid"],)
            ).fetchone()[0]
        self.assertEqual(status, "SENT")

    def test_same_key_rejects_a_different_request_without_new_writes(self):
        idempotency_key = f"registration-{uuid.uuid4()}"
        first_payload = self._payload()
        first_status, first_body, _ = self._post_registration(
            first_payload, idempotency_key
        )
        changed_payload = {**first_payload, "full_name": "Solicitud diferente"}

        second_status, second_body, _ = self._post_registration(
            changed_payload, idempotency_key
        )

        self.assertEqual(first_status, 201)
        self.assertEqual(second_status, 409)
        self.assertEqual(second_body["code"], "IDEMPOTENCY_KEY_REUSED")
        with self.psycopg.connect(**self.database_options) as database:
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM user_account WHERE email = %s",
                    (first_payload["email"],),
                ).fetchone()[0],
                1,
            )
            self.assertEqual(database.execute("SELECT count(*) FROM outbox_event").fetchone()[0], 1)
            self.assertEqual(
                str(
                    database.execute(
                        "SELECT resource_public_uuid FROM idempotency_record"
                    ).fetchone()[0]
                ),
                first_body["account_uuid"],
            )

    def test_worker_records_provider_failure_through_finish_function(self):
        from legalcode.outbox.providers import EmailProviderError
        from legalcode.outbox.worker import process_one

        class FailingProvider:
            def send_email_verification(self, **message):
                raise EmailProviderError("simulated")

        response_status, _, _ = self._post_registration(
            self._payload(), f"registration-{uuid.uuid4()}"
        )
        self.assertEqual(response_status, 201)

        self.assertEqual(process_one(FailingProvider()), "retry")
        with self.psycopg.connect(**self.database_options) as database:
            status, attempts, error_code = database.execute(
                "SELECT status, attempt_count, last_error FROM outbox_event"
            ).fetchone()
        self.assertEqual((status, attempts, error_code), ("PENDING", 1, "PROVIDER_UNAVAILABLE"))

    def _register_and_send_link(self):
        from legalcode.outbox.worker import process_one

        class RecordingProvider:
            def __init__(self):
                self.calls = []

            def send_email_verification(self, **message):
                self.calls.append(message)

        payload = self._payload()
        status, body, _ = self._post_registration(payload, f"registration-{uuid.uuid4()}")
        self.assertEqual(status, 201)
        provider = RecordingProvider()
        self.assertEqual(process_one(provider), "sent")
        link = urlsplit(provider.calls[0]["verification_url"])
        token = parse_qs(urlsplit(link.fragment).query)["token"][0]
        return body["account_uuid"], payload["email"], token

    @staticmethod
    def _post_verification(token):
        from rest_framework.test import APIClient

        response = APIClient().post(
            "/api/v1/identity/email-verifications/", {"token": token}, format="json"
        )
        return response.status_code, response.json()

    def _account_state(self, account_uuid):
        with self.psycopg.connect(**self.database_options) as database:
            return database.execute(
                "SELECT status, updated_at FROM user_account WHERE public_uuid = %s",
                (account_uuid,),
            ).fetchone()

    def test_verification_link_activates_account_once(self):
        account_uuid, _, token = self._register_and_send_link()
        self.assertEqual(self._account_state(account_uuid)[0], "INACTIVE")

        first = self._post_verification(token)
        activated = self._account_state(account_uuid)
        second = self._post_verification(token)

        self.assertEqual(
            first,
            (200, {"account_uuid": account_uuid, "status": "ACTIVE", "already_verified": False}),
        )
        self.assertEqual(
            second,
            (200, {"account_uuid": account_uuid, "status": "ACTIVE", "already_verified": True}),
        )
        self.assertEqual(activated[0], "ACTIVE")
        self.assertEqual(self._account_state(account_uuid), activated)  # Sin escrituras nuevas.
        with self.psycopg.connect(**self.database_options) as database:
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM outbox_event WHERE aggregate_uuid = %s",
                    (account_uuid,),
                ).fetchone()[0],
                1,
            )

    def test_invalid_or_tampered_token_changes_nothing(self):
        account_uuid, _, token = self._register_and_send_link()
        tampered = token[:-1] + ("A" if token[-1] != "A" else "B")

        for candidate in ("token-inexistente", tampered):
            with self.subTest(candidate=candidate[:10]):
                status, body = self._post_verification(candidate)
                self.assertEqual((status, body["code"]), (400, "INVALID_VERIFICATION_TOKEN"))
        self.assertEqual(self._post_verification("")[1]["code"], "VALIDATION_ERROR")
        self.assertEqual(self._account_state(account_uuid)[0], "INACTIVE")

    def test_expired_token_changes_nothing(self):
        from django.conf import settings

        from legalcode.identity.verification import make_verification_token

        account_uuid, email, _ = self._register_and_send_link()
        issued_at = datetime.now(UTC) - timedelta(
            seconds=settings.EMAIL_VERIFICATION_MAX_AGE_SECONDS + 60
        )
        expired = make_verification_token(uuid.UUID(account_uuid), email, issued_at)

        status, body = self._post_verification(expired)

        self.assertEqual((status, body["code"]), (410, "VERIFICATION_TOKEN_EXPIRED"))
        self.assertEqual(self._account_state(account_uuid)[0], "INACTIVE")

    def test_link_is_rejected_after_email_change_or_for_non_verifiable_account(self):
        account_uuid, _, token = self._register_and_send_link()
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "UPDATE user_account SET email = %s WHERE public_uuid = %s",
                (f"cambiado-{uuid.uuid4()}@example.test", account_uuid),
            )
        self.assertEqual(self._post_verification(token)[1]["code"], "INVALID_VERIFICATION_TOKEN")

        other_uuid, _, other_token = self._register_and_send_link()
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                """
                UPDATE user_account
                   SET status = 'PENDING_DELETION',
                       deletion_scheduled_at = now() + interval '30 days'
                 WHERE public_uuid = %s
                """,
                (other_uuid,),
            )
        status, body = self._post_verification(other_token)
        self.assertEqual((status, body["code"]), (409, "ACCOUNT_NOT_VERIFIABLE"))
        self.assertEqual(self._account_state(other_uuid)[0], "PENDING_DELETION")
