from django.middleware.csrf import rotate_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import (
    EmailVerificationSerializer,
    ErrorSerializer,
    LoginSerializer,
    RegistrationCreatedSerializer,
    RegistrationOptionsSerializer,
    RegistrationRequestSerializer,
    SessionSerializer,
)
from .services import IdentityServiceError, get_registration_options, register_local_account
from .sessions import (
    _invalid_login,
    authenticate_local,
    establish_session,
    session_account,
    session_payload,
)
from .verification import verify_local_email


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
        operation_id="verifyLocalEmail",
        request=EmailVerificationSerializer,
        responses={204: None, 400: ErrorSerializer},
        tags=["Identidad"],
    )
    def post(self, request):
        serializer = EmailVerificationSerializer(data=request.data)
        if not serializer.is_valid() or not verify_local_email(serializer.validated_data["token"]):
            return Response(
                {
                    "code": "INVALID_VERIFICATION_TOKEN",
                    "detail": "El enlace de verificación no es válido o ha vencido.",
                },
                status=400,
            )
        return Response(status=204)


class SessionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(responses={200: SessionSerializer, 204: None}, tags=["Identidad"])
    @method_decorator(ensure_csrf_cookie)
    def get(self, request):
        account = session_account(request.session)
        if account is None:
            return Response(status=204, headers={"Cache-Control": "no-store"})
        return Response(
            session_payload(request.session, account), headers={"Cache-Control": "no-store"}
        )

    @extend_schema(
        request=LoginSerializer,
        responses={
            200: SessionSerializer, 400: ErrorSerializer, 401: ErrorSerializer,
            403: None, 409: ErrorSerializer, 503: ErrorSerializer,
        },
        parameters=[
            OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=True)
        ],
        tags=["Identidad"],
    )
    @method_decorator(csrf_protect)
    def post(self, request):
        idempotency_key = request.headers.get("Idempotency-Key", "")
        serializer = LoginSerializer(data=request.data)
        if not 16 <= len(idempotency_key) <= 128 or not serializer.is_valid():
            return Response(
                {"code": "INVALID_LOGIN_REQUEST", "detail": "Revisa los datos de acceso."},
                status=400,
            )
        try:
            account = authenticate_local(
                **serializer.validated_data, idempotency_key=idempotency_key
            )
        except IdentityServiceError as error:
            return _error_response(_invalid_login() if error.http_status == 401 else error)
        if account is None:
            return _error_response(_invalid_login())
        establish_session(request.session, account)
        rotate_token(request)
        return Response(
            session_payload(request.session, account), headers={"Cache-Control": "no-store"}
        )

    @extend_schema(responses={204: None}, tags=["Identidad"])
    @method_decorator(csrf_protect)
    def delete(self, request):
        request.session.flush()
        return Response(status=204, headers={"Cache-Control": "no-store"})
