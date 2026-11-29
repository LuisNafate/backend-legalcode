from uuid import UUID, uuid5

from django.db import connection, transaction
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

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
