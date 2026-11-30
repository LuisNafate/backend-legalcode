import base64
import hashlib
import secrets
import time
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.db import connection
from django.http import HttpResponseRedirect
from django.middleware.csrf import rotate_token
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_GET
from drf_spectacular.utils import extend_schema
from google.auth import exceptions
from google.auth.transport.requests import Request
from google.oauth2.id_token import verify_oauth2_token
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.accounts.models import UserAccount

from .serializers import GoogleRegistrationSerializer, SessionSerializer
from .services import IdentityServiceError, register_account
from .sessions import _eligible, establish_session, session_payload

AUTHORIZATION = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
FLOW = "google_authorization"
PENDING = "google_registration"
TTL = 600


def _now():
    return int(time.time())


def _redirect(target):
    response = HttpResponseRedirect(f"{settings.LEGALCODE_FRONTEND_ORIGIN.rstrip('/')}/#/{target}")
    response["Cache-Control"] = "no-store"
    response["Referrer-Policy"] = "no-referrer"
    return response


def google_enabled():
    return bool(
        settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET and settings.GOOGLE_REDIRECT_URI
    )


@require_GET
def google_start(request):
    if not google_enabled():
        return _redirect("acceso?google=unavailable")
    state, nonce, verifier = [secrets.token_urlsafe(32) for _ in range(3)]
    request.session.pop(PENDING, None)
    request.session[FLOW] = {
        "state": state,
        "nonce": nonce,
        "verifier": verifier,
        "expires": _now() + TTL,
    }
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode()
    params = urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID,
            "redirect_uri": settings.GOOGLE_REDIRECT_URI,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge_method": "S256",
            "code_challenge": challenge.rstrip("="),
        }
    )
    return HttpResponseRedirect(f"{AUTHORIZATION}?{params}", headers={"Cache-Control": "no-store"})


class GoogleTransport(Request):
    def __call__(self, url, method="GET", body=None, headers=None, timeout=5, **kwargs):
        return super().__call__(url, method, body, headers, min(timeout, 5), **kwargs)


def _verified_claims(code, flow):
    token = requests.post(
        TOKEN,
        data={
            "code": code,
            "client_id": settings.GOOGLE_CLIENT_ID,
            "client_secret": settings.GOOGLE_CLIENT_SECRET,
            "redirect_uri": settings.GOOGLE_REDIRECT_URI,
            "code_verifier": flow["verifier"],
            "grant_type": "authorization_code",
        },
        timeout=5,
        allow_redirects=False,
    )
    token.raise_for_status()
    return verify_oauth2_token(
        token.json()["id_token"], GoogleTransport(), settings.GOOGLE_CLIENT_ID
    )


def _subject_account(subject):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT user_id FROM auth_identity WHERE provider='GOOGLE' AND provider_subject=%s",
            [subject],
        )
        identity = cursor.fetchone()
    return UserAccount.objects.filter(pk=identity[0]).first() if identity else None


def _open_session(request, account):
    now = timezone.now()
    UserAccount.objects.filter(pk=account.pk).update(last_login=now, last_activity_at=now)
    establish_session(request.session, account)
    rotate_token(request)


@require_GET
def google_callback(request):
    flow = request.session.pop(FLOW, None)
    failure = "acceso?google=error"
    code = request.GET.get("code", "")
    state = request.GET.get("state", "")
    if not (
        google_enabled()
        and flow
        and _now() < flow["expires"]
        and 0 < len(code) < 4096
        and len(state) < 100
        and constant_time_compare(flow["state"], state)
    ):
        return _redirect(failure)
    try:
        claims = _verified_claims(code, flow)
        if not constant_time_compare(claims.get("nonce", ""), flow["nonce"]):
            return _redirect(failure)
        subject = claims["sub"]
        email = serializers.EmailField(max_length=254).run_validation(claims["email"])
        if claims.get("email_verified") is not True or not isinstance(subject, str):
            return _redirect(failure)
        if not 0 < len(subject) <= 255:
            return _redirect(failure)
    except (
        requests.RequestException,
        exceptions.GoogleAuthError,
        ValueError,
        KeyError,
        TypeError,
        serializers.ValidationError,
    ):
        return _redirect(failure)
    account = _subject_account(subject)
    if account is not None:
        if not _eligible(account, timezone.now()):
            return _redirect(failure)
        _open_session(request, account)
        return _redirect("inicio")
    if not (email.casefold().endswith("@gmail.com") or claims.get("hd")):
        return _redirect("acceso?google=contact")
    name = claims.get("name")
    request.session[PENDING] = {
        "subject": subject,
        "email": email,
        "name": name[:150] if isinstance(name, str) else "",
        "expires": _now() + TTL,
    }
    return _redirect("registro-google")


class GoogleRegistrationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def pending(self, request):
        data = request.session.get(PENDING)
        if google_enabled() and data and _now() < data["expires"]:
            return data
        request.session.pop(PENDING, None)
        return None

    @extend_schema(exclude=True)
    @method_decorator(ensure_csrf_cookie)
    def get(self, request):
        data = self.pending(request)
        result = {"email": data["email"], "fullName": data["name"]} if data else None
        return Response(result, status=200 if data else 404, headers={"Cache-Control": "no-store"})

    @extend_schema(request=GoogleRegistrationSerializer, responses={201: SessionSerializer})
    @method_decorator(csrf_protect)
    def post(self, request):
        data = self.pending(request)
        if not data:
            return Response(
                {"detail": "El acceso de Google venció. Vuelve a iniciarlo."}, status=400
            )
        key = request.headers.get("Idempotency-Key", "")
        if not 16 <= len(key) <= 128:
            return Response({"detail": "Falta una llave de idempotencia válida."}, status=400)
        serializer = GoogleRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = register_account(
                {
                    **serializer.validated_data,
                    "email": data["email"],
                    "google_subject": data["subject"],
                },
                key,
            )
        except IdentityServiceError as error:
            # Mismo formato que el registro por correo: el código permite al formulario recargar
            # las opciones ante TERMS_NOT_CURRENT o PURPOSE_NOT_CURRENT. La autorización de Google
            # pendiente se conserva, así que se puede reenviar sin reiniciar Google.
            return Response(
                {"code": error.code, "detail": error.detail}, status=error.http_status
            )
        account = UserAccount.objects.filter(
            public_uuid=result.account_uuid, status="ACTIVE"
        ).first()
        if account is None:
            return Response({"detail": "La cuenta no está disponible."}, status=403)
        request.session.pop(PENDING, None)
        _open_session(request, account)
        return Response(
            session_payload(request.session, account),
            status=201,
            headers={"Cache-Control": "no-store"},
        )
