from uuid import uuid4

from django.db import connection, transaction
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from psycopg.types.json import Jsonb
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication

ADMIN_SQL = """
SELECT EXISTS (
    SELECT 1 FROM user_role
    JOIN role ON role.id=user_role.role_id
    JOIN user_account ON user_account.id=user_role.user_id
    WHERE user_role.user_id=%s AND role.code='ADMIN' AND user_account.status='ACTIVE'
)
"""


def _require_admin(cursor, account_id):
    cursor.execute(ADMIN_SQL, [account_id])
    if not cursor.fetchone()[0]:
        raise PermissionDenied()


class AdminAccountsView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(operation_id="listAdminAccounts", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        with connection.cursor() as cursor:
            _require_admin(cursor, request.user.pk)
            cursor.execute(
                """
                SELECT public_uuid, full_name, email, status
                FROM user_account WHERE status <> 'ANONYMIZED'
                ORDER BY created_at DESC, public_uuid LIMIT 100
                """
            )
            fields = ("publicId", "fullName", "email", "status")
            rows = [dict(zip(fields, row, strict=True)) for row in cursor.fetchall()]
        return Response(rows, headers={"Cache-Control": "no-store"})


class AdminDeactivateAccountView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(operation_id="deactivateAdminAccount", request=None, responses={204: None})
    def post(self, request, account_uuid):
        if request.headers.get("Idempotency-Key", "").lower() != str(account_uuid):
            raise ValidationError({"Idempotency-Key": "Usa el UUID de la cuenta."})
        with transaction.atomic(), connection.cursor() as cursor:
            _require_admin(cursor, request.user.pk)
            cursor.execute(
                "SELECT id,status FROM user_account WHERE public_uuid=%s FOR UPDATE",
                [account_uuid],
            )
            account = cursor.fetchone()
            if account is None:
                raise NotFound()
            identifier, status = account
            cursor.execute(
                "SELECT EXISTS (SELECT 1 FROM user_role JOIN role ON role.id=user_role.role_id "
                "WHERE user_id=%s AND code='ADMIN')",
                [identifier],
            )
            if cursor.fetchone()[0]:
                raise PermissionDenied("La cuenta administrativa requiere aprovisionamiento.")
            if status == "INACTIVE":
                return Response(status=204)
            if status != "ACTIVE":
                raise ValidationError("La cuenta no se puede desactivar en su estado actual.")
            cursor.execute(
                """
                UPDATE user_account SET status='INACTIVE',
                    email_verified_at=coalesce(email_verified_at,statement_timestamp())
                WHERE id=%s
                """,
                [identifier],
            )
            cursor.execute(
                """
                INSERT INTO admin_audit_log(actor_user_id,action,entity_type,entity_uuid,
                    before_data,after_data,correlation_uuid)
                VALUES(%s,'DEACTIVATE_ACCOUNT','USER_ACCOUNT',%s,%s,%s,%s)
                """,
                [request.user.pk, account_uuid, Jsonb({"status": status}),
                 Jsonb({"status": "INACTIVE"}), uuid4()],
            )
        return Response(status=204)
