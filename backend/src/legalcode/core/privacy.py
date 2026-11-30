import json
from uuid import UUID, uuid4, uuid5

from django.db import connection, transaction
from django.http import JsonResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from psycopg.types.json import Jsonb
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.core.administration import _require_admin
from legalcode.identity.services import IdentityServiceError, _reserve_or_replay, _rows_as_dicts
from legalcode.identity.sessions import LegalCodeSessionAuthentication

FIELDS = (
    "publicId",
    "folio",
    "kind",
    "detail",
    "status",
    "receivedAt",
    "dueDate",
    "resolution",
)
SELECT = """
SELECT request_uuid, folio, request_type, request_detail, status,
       received_at, due_response_at, resolution
FROM privacy_request WHERE user_id=%s
"""
ADMIN_SCOPE = "privacy.transition"
UUID_HEADER = OpenApiParameter("Idempotency-Key", OpenApiTypes.UUID, "header", required=True)
NO_STORE = {"Cache-Control": "no-store"}
TRANSITIONS = {
    "VERIFY": ({"RECEIVED"}, "VERIFYING"),
    "EXTEND": ({"VERIFYING"}, "VERIFYING"),
    "RESPOND": ({"VERIFYING"}, "RESPONDED"),
    "REJECT": ({"VERIFYING"}, "REJECTED"),
    "COMPLETE": ({"RESPONDED"}, "COMPLETED"),
}


class PrivacyTransitionConflict(APIException):
    status_code = 409
    default_detail = "La acción no está disponible en el estado actual."


class PrivacySerializer(serializers.Serializer):
    kind = serializers.ChoiceField(
        choices=["ACCESS", "RECTIFY", "CANCEL", "OPPOSE", "REVOKE_CONSENT"]
    )
    detail = serializers.CharField(max_length=2000)


class PrivacyRequestsView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute(
                SELECT + " ORDER BY received_at DESC, id DESC LIMIT 100", [request.user.pk]
            )
            requests = [dict(zip(FIELDS, row, strict=True)) for row in cursor.fetchall()]
        return Response(requests, headers={"Cache-Control": "no-store"})

    @extend_schema(
        request=PrivacySerializer,
        responses={201: OpenApiTypes.OBJECT, 409: None},
        parameters=[
            OpenApiParameter("Idempotency-Key", OpenApiTypes.UUID, "header", required=True)
        ],
    )
    def post(self, request):
        serializer = PrivacySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            key = UUID(request.headers.get("Idempotency-Key", ""))
        except ValueError as exc:
            raise ValidationError({"Idempotency-Key": "Se requiere un UUID."}) from exc
        identifier = uuid5(request.user.public_uuid, f"privacy:{key}")
        kind, detail = (serializer.validated_data[name] for name in ("kind", "detail"))
        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute(
                "SELECT 1 FROM user_account WHERE id=%s AND status='ACTIVE' FOR UPDATE",
                [request.user.pk],
            )
            if cursor.fetchone() is None:
                return Response(status=403)
            cursor.execute(SELECT + " AND request_uuid=%s", [request.user.pk, identifier])
            row = cursor.fetchone()
            if row is not None and row[2:4] != (kind, detail):
                return Response({"detail": "La llave se usó para otra solicitud."}, status=409)
            if row is None:
                cursor.execute(
                    """
                    INSERT INTO privacy_request(request_uuid,folio,user_id,request_type,
                                                request_detail,channel,identity_check)
                    VALUES(%s,'ARCO-' || to_char(now() AT TIME ZONE 'America/Mexico_City','YYYY')
                           || '-' || to_char(nextval('privacy_folio_seq'),'FM0000000000'),
                           %s,%s,%s,'FORM','SESSION')
                    RETURNING request_uuid,folio,request_type,request_detail,status,
                              received_at,due_response_at,resolution
                    """,
                    [identifier, request.user.pk, kind, detail],
                )
                row = cursor.fetchone()
        return Response(
            dict(zip(FIELDS, row, strict=True)), status=201, headers={"Cache-Control": "no-store"}
        )


class PrivacyTransitionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=TRANSITIONS)
    resolution = serializers.CharField(max_length=2000, required=False)
    fullName = serializers.CharField(max_length=150, required=False)
    purposeId = serializers.UUIDField(required=False)

    def validate(self, attrs):
        if attrs["action"] != "VERIFY" and "resolution" not in attrs:
            raise ValidationError({"resolution": "Indica la decisión para el titular."})
        if attrs["action"] != "COMPLETE" and ("fullName" in attrs or "purposeId" in attrs):
            raise ValidationError("La rectificación y la revocación se aplican al completar.")
        return attrs


class AdminPrivacyRequestsView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(operation_id="listAdminPrivacyRequests", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        with connection.cursor() as cursor:
            _require_admin(cursor, request.user.pk)
            cursor.execute("""
                SELECT p.request_uuid AS "publicId", p.folio, p.request_type AS kind,
                       p.request_detail AS detail, p.status, p.due_response_at AS "dueDate",
                       p.due_effective_at AS "effectiveDate", p.extended, p.resolution,
                       u.public_uuid AS "accountId", u.full_name AS "fullName",
                       CASE WHEN p.request_type IN ('REVOKE_CONSENT','OPPOSE') THEN (
                           SELECT jsonb_agg(jsonb_build_object(
                               'publicId', purpose.public_uuid, 'description', purpose.description,
                               'version', doc.version) ORDER BY doc.version, purpose.code)
                           FROM consent c
                           JOIN processing_purpose purpose ON purpose.id = c.purpose_id
                           JOIN legal_document doc ON doc.id = purpose.legal_document_id
                           WHERE c.user_id = u.id AND c.revoked_at IS NULL
                             AND purpose.purpose_type = 'OPTIONAL'
                       )::text END AS purposes
                FROM privacy_request p JOIN user_account u ON u.id = p.user_id
                WHERE p.status NOT IN ('REJECTED','COMPLETED')
                ORDER BY (p.request_type='CANCEL' AND p.status='RESPONDED'),
                         p.due_response_at, p.received_at, p.request_uuid LIMIT 100
            """)
            rows = _rows_as_dicts(cursor)
        for row in rows:
            row["purposes"] = json.loads(row["purposes"]) if row["purposes"] else []
        return Response(rows, headers=NO_STORE)


def _fulfill_privacy_request(cursor, user_id, kind, data):
    if kind == "CANCEL":
        raise PrivacyTransitionConflict("La cancelación exige el proceso de supresión.")
    cursor.execute(
        "SELECT 1 FROM user_account WHERE id=%s AND status='ACTIVE' FOR UPDATE",
        [user_id],
    )
    if cursor.fetchone() is None:
        raise PrivacyTransitionConflict("La cuenta no está activa.")
    if kind == "RECTIFY":
        if "fullName" not in data or "purposeId" in data:
            raise ValidationError("Indica el nombre completo rectificado.")
        cursor.execute(
            "UPDATE user_account SET full_name=%s, updated_at=statement_timestamp() "
            "WHERE id=%s",
            [data["fullName"], user_id],
        )
    elif kind in {"REVOKE_CONSENT", "OPPOSE"}:
        if "purposeId" not in data or "fullName" in data:
            raise ValidationError("Selecciona la finalidad opcional que dejará de procesarse.")
        cursor.execute(
            """
            UPDATE consent c SET revoked_at=statement_timestamp()
            FROM processing_purpose p
            WHERE c.purpose_id=p.id AND p.public_uuid=%s AND p.purpose_type='OPTIONAL'
              AND c.user_id=%s AND c.revoked_at IS NULL
            """,
            [data["purposeId"], user_id],
        )
        if not cursor.rowcount:
            raise PrivacyTransitionConflict(
                "La finalidad no tiene un consentimiento opcional vigente."
            )
    elif "fullName" in data or "purposeId" in data:
        raise ValidationError("Esta solicitud no admite cambios de perfil ni de finalidad.")


def _transition_privacy_request(cursor, request_uuid, actor, data):
    cursor.execute(
        """
        SELECT user_id, request_type, status, extended
        FROM privacy_request WHERE request_uuid=%s FOR UPDATE
        """,
        [request_uuid],
    )
    row = cursor.fetchone()
    if row is None:
        raise NotFound()
    user_id, kind, current_status, extended = row
    if user_id == actor:
        raise PermissionDenied("Otro administrador debe revisar tu solicitud.")
    action = data["action"]
    allowed, status = TRANSITIONS[action]
    if current_status not in allowed or (action == "EXTEND" and extended):
        raise PrivacyTransitionConflict()
    if action == "COMPLETE":
        _fulfill_privacy_request(cursor, user_id, kind, data)
    cursor.execute(
        """
        UPDATE privacy_request SET status=%s, handled_by=%s,
            extended=extended OR %s, resolution=coalesce(%s,resolution),
            responded_at=CASE WHEN %s THEN statement_timestamp() ELSE responded_at END,
            executed_at=CASE WHEN %s THEN statement_timestamp() ELSE executed_at END
        WHERE request_uuid=%s
        """,
        [status, actor, action == "EXTEND", data.get("resolution"),
         action in {"RESPOND", "REJECT"}, action == "COMPLETE", request_uuid],
    )
    cursor.execute(
        """
        INSERT INTO admin_audit_log(actor_user_id,action,entity_type,entity_uuid,
                                    before_data,after_data,correlation_uuid)
        VALUES(%s,%s,'PRIVACY_REQUEST',%s,%s,%s,%s)
        """,
        [actor, f"PRIVACY_{action}", request_uuid, Jsonb({"status": current_status}),
         Jsonb({"status": status}), uuid4()],
    )


class AdminPrivacyTransitionView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(
        operation_id="transitionPrivacyRequest", request=PrivacyTransitionSerializer,
        parameters=[UUID_HEADER], responses={204: None, 409: None},
    )
    def post(self, request, request_uuid):
        serializer = PrivacyTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            key = UUID(request.headers.get("Idempotency-Key", ""))
        except ValueError as exc:
            raise ValidationError({"Idempotency-Key": "Se requiere un UUID."}) from exc
        canonical = json.dumps(
            [str(request_uuid), serializer.validated_data], sort_keys=True, default=str
        ).encode()
        try:
            with transaction.atomic(), connection.cursor() as cursor:
                _require_admin(cursor, request.user.pk)
                key_hash, replay = _reserve_or_replay(
                    cursor, f"{request.user.public_uuid}:{key}", canonical,
                    scope=ADMIN_SCOPE, success_status=204,
                )
                if replay is None:
                    _transition_privacy_request(
                        cursor, request_uuid, request.user.pk, serializer.validated_data
                    )
                    cursor.execute(
                        """
                        UPDATE idempotency_record SET status='COMPLETED', http_status=204,
                            resource_public_uuid=%s WHERE scope=%s AND key_hash=%s
                        """,
                        [request_uuid, ADMIN_SCOPE, key_hash],
                    )
        except IdentityServiceError as exc:
            return Response({"detail": exc.detail}, status=exc.http_status, headers=NO_STORE)
        return Response(status=204, headers=NO_STORE)


class PrivacyExportView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(operation_id="exportPrivacyRequest", responses=OpenApiTypes.OBJECT)
    def get(self, request, request_uuid):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT p.folio,u.public_uuid,u.email,u.full_name,u.sex,u.profile_type,
                       u.adult_declared_at,u.created_at,u.last_login
                FROM privacy_request p JOIN user_account u ON u.id=p.user_id
                WHERE p.request_uuid=%s AND p.user_id=%s
                  AND p.request_type='ACCESS' AND p.status='COMPLETED' AND u.status='ACTIVE'
                """,
                [request_uuid, request.user.pk],
            )
            profiles = _rows_as_dicts(cursor)
            if not profiles:
                raise NotFound()
            profile = profiles[0]
            folio = profile.pop("folio")
            export = {"folio": folio, "profile": profile}
            for label, query in EXPORT_QUERIES.items():
                cursor.execute(query, [request.user.pk])
                export[label] = _rows_as_dicts(cursor)
            for answer in export["answers"]:
                answer["submitted_answer"] = json.loads(answer["submitted_answer"])
        return JsonResponse(export, headers={
            **NO_STORE, "Content-Disposition": f'attachment; filename="{folio}.json"',
        })


EXPORT_QUERIES = {
    "terms": """
        SELECT d.public_uuid, d.version, a.accepted_at
        FROM document_acceptance a JOIN legal_document d ON d.id=a.legal_document_id
        WHERE a.user_id=%s ORDER BY a.accepted_at,d.public_uuid
    """,
    "consents": """
        SELECT p.public_uuid, p.code, p.description, d.version, c.granted_at,c.revoked_at
        FROM consent c JOIN processing_purpose p ON p.id=c.purpose_id
        JOIN legal_document d ON d.id=p.legal_document_id
        WHERE c.user_id=%s ORDER BY c.granted_at,p.public_uuid
    """,
    "attempts": """
        SELECT a.public_uuid, v.public_uuid AS course_version, a.kind, a.status, a.score,
               a.stars, a.started_at, a.finished_at
        FROM learning_attempt a JOIN course_version v ON v.id=a.course_version_id
        WHERE a.user_id=%s ORDER BY a.started_at,a.public_uuid
    """,
    "answers": """
        SELECT a.public_uuid AS attempt_uuid, i.sequence_no, r.submitted_answer::text,
               r.is_correct, r.answered_at
        FROM attempt_answer r JOIN attempt_item i ON i.id=r.attempt_item_id
        JOIN learning_attempt a ON a.id=i.attempt_id
        WHERE a.user_id=%s ORDER BY a.started_at,a.public_uuid,i.sequence_no
    """,
    "projects": """
        SELECT public_uuid,name,description,project_type,status,created_at,updated_at
        FROM software_project WHERE owner_user_id=%s ORDER BY created_at,public_uuid
    """,
    "audits": """
        SELECT a.public_uuid,p.public_uuid AS project_uuid,a.rcn_folio,a.status,a.global_status,
               a.compliance_score,a.started_at,a.completed_at
        FROM audit_run a JOIN software_project p ON p.id=a.project_id
        WHERE a.initiated_by=%s ORDER BY a.started_at,a.public_uuid
    """,
    "certificates": """
        SELECT id AS public_uuid,folio,course_title,version_no,issued_at,status
        FROM certificate WHERE user_id=%s ORDER BY issued_at,id
    """,
    "requests": SELECT + " ORDER BY received_at,id",
}
