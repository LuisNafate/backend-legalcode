from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import (
    EmailVerificationRequestSerializer,
    EmailVerificationResultSerializer,
    ErrorSerializer,
    RegistrationCreatedSerializer,
    RegistrationOptionsSerializer,
    RegistrationRequestSerializer,
)
from .services import IdentityServiceError, get_registration_options, register_local_account
from .verification import verify_email


def _error_response(error):
    return Response(
        {"code": error.code, "detail": error.detail}, status=error.http_status
    )


class RegistrationOptionsView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        operation_id="getRegistrationOptions",
        summary="Consultar documentos y finalidades vigentes para registro",
        responses={200: RegistrationOptionsSerializer, 503: ErrorSerializer},
        tags=["Identidad"],
    )
    def get(self, request):
        try:
            return Response(get_registration_options())
        except IdentityServiceError as error:
            return _error_response(error)


class RegistrationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        operation_id="registerAccount",
        summary="Registrar una cuenta local",
        parameters=[
            OpenApiParameter(
                name="Idempotency-Key",
                type=str,
                location=OpenApiParameter.HEADER,
                required=True,
                description="Llave opaca de 16 a 128 caracteres para reintentos.",
            ),
            OpenApiParameter(
                name="Idempotency-Replayed",
                type=str,
                location=OpenApiParameter.HEADER,
                enum=["true"],
                description="Presente cuando la respuesta reproduce un éxito anterior.",
                response=[201],
            ),
        ],
        request=RegistrationRequestSerializer,
        responses={
            201: RegistrationCreatedSerializer,
            400: ErrorSerializer,
            409: ErrorSerializer,
            422: ErrorSerializer,
            503: ErrorSerializer,
        },
        tags=["Identidad"],
    )
    def post(self, request):
        idempotency_key = request.headers.get("Idempotency-Key", "")
        if not 16 <= len(idempotency_key) <= 128:
            return Response(
                {
                    "code": "INVALID_IDEMPOTENCY_KEY",
                    "detail": "Idempotency-Key debe tener entre 16 y 128 caracteres.",
                },
                status=400,
            )

        serializer = RegistrationRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "code": "VALIDATION_ERROR",
                    "detail": "La solicitud contiene campos inválidos.",
                    "fields": serializer.errors,
                },
                status=422,
            )
        try:
            result = register_local_account(serializer.validated_data, idempotency_key)
        except IdentityServiceError as error:
            return _error_response(error)
        response = Response({"account_uuid": result.account_uuid}, status=201)
        if result.replayed:
            response["Idempotency-Replayed"] = "true"
        return response


class EmailVerificationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        operation_id="verifyEmail",
        summary="Confirmar el correo con el token del enlace de verificación",
        request=EmailVerificationRequestSerializer,
        responses={
            200: EmailVerificationResultSerializer,
            400: ErrorSerializer,
            409: ErrorSerializer,
            410: ErrorSerializer,
            422: ErrorSerializer,
        },
        tags=["Identidad"],
    )
    def post(self, request):
        serializer = EmailVerificationRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "code": "VALIDATION_ERROR",
                    "detail": "La solicitud contiene campos inválidos.",
                    "fields": serializer.errors,
                },
                status=422,
            )
        try:
            result = verify_email(serializer.validated_data["token"])
        except IdentityServiceError as error:
            return _error_response(error)
        return Response(
            {
                "account_uuid": result.account_uuid,
                "status": "ACTIVE",
                "already_verified": result.already_verified,
            },
            status=200,
        )
