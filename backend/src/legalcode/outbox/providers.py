import json
import logging
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.mail import EmailMessage, get_connection

from legalcode.identity.verification import issue_verification_token


class EmailProviderError(Exception):
    pass


def _verification_body(email, account_uuid, event_uuid):
    token = issue_verification_token(email=email, account_uuid=account_uuid, event_uuid=event_uuid)
    query = urlencode({"token": token})
    origin = settings.LEGALCODE_FRONTEND_ORIGIN.rstrip("/")
    return (
        f"Abre este enlace para verificar tu cuenta de LegalCode:\n\n{origin}/#/verificar?{query}"
    )


class ConsoleEmailProvider:
    def send_email_verification(self, *, email, account_uuid, event_uuid, idempotency_key):
        if not settings.DEBUG:
            logging.getLogger(__name__).warning("Correo: Proveedor de consola deshabilitado en producción.")
            raise EmailProviderError("El proveedor de consola solo está disponible en desarrollo.")
        EmailMessage(
            subject="Verifica tu correo en LegalCode",
            body=_verification_body(email, account_uuid, event_uuid),
            to=["dev-verification@example.test"],
            headers={"Message-ID": f"<legalcode-verification-{idempotency_key}@example.test>"},
            connection=get_connection("django.core.mail.backends.console.EmailBackend"),
        ).send()


class ResendEmailProvider:
    def send_email_verification(self, *, email, account_uuid, event_uuid, idempotency_key):
        if not settings.RESEND_API_KEY or not settings.RESEND_FROM_EMAIL:
            logging.getLogger(__name__).warning("Correo: Falta RESEND_API_KEY o RESEND_FROM_EMAIL.")
            raise EmailProviderError("Falta configurar el envío de correo.")
        payload = json.dumps(
            {
                "from": settings.RESEND_FROM_EMAIL,
                "to": [email],
                "subject": "Verifica tu correo en LegalCode",
                "text": _verification_body(email, account_uuid, event_uuid),
            }
        ).encode()
        request = Request(
            "https://api.resend.com/emails",
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                "Content-Type": "application/json",
                "User-Agent": "LegalCode/1.0",
                "Idempotency-Key": idempotency_key,
            },
        )
        try:
            with urlopen(request, timeout=10) as response:
                if not 200 <= response.status < 300:
                    raise EmailProviderError("No fue posible enviar el correo.")
        except HTTPError as exc:
            detail = "sin código reconocido"
            try:
                body = exc.read(4096)
                if body.strip() == b"error code: 1010":
                    detail = "bloqueo 1010"
                else:
                    payload = json.loads(body)
                    name = payload.get("name") if isinstance(payload, dict) else None
                    if name in ("validation_error", "invalid_api_key", "restricted_api_key",
                                "missing_api_key", "invalid_access", "invalid_from_address",
                                "rate_limit_exceeded", "application_error"):
                        detail = name
            except (ValueError, OSError):
                pass
            logging.getLogger(__name__).warning("Resend: HTTP %d (%s)", exc.code, detail)
            raise EmailProviderError("Resend rechazó el envío.") from None
        except (URLError, TimeoutError) as exc:
            reason = getattr(exc, "reason", exc)
            logging.getLogger(__name__).warning("Resend: conexión fallida (%s)", type(reason).__name__)
            raise EmailProviderError("No fue posible enviar el correo.") from None

class BrevoEmailProvider:
    def send_email_verification(self, *, email, account_uuid, event_uuid, idempotency_key):
        if not settings.BREVO_API_KEY or not settings.BREVO_FROM_EMAIL:
            raise EmailProviderError("Falta configurar el remitente o la clave de Brevo.")
        payload = {
            "sender": {"name": "LegalCode", "email": settings.BREVO_FROM_EMAIL},
            "to": [{"email": email}],
            "subject": "Verifica tu correo en LegalCode",
            "textContent": _verification_body(email, account_uuid, event_uuid),
            "headers": {"idempotencyKey": str(event_uuid)},
        }
        request = Request(
            "https://api.brevo.com/v3/smtp/email",
            data=json.dumps(payload).encode(),
            headers={"api-key": settings.BREVO_API_KEY, "Content-Type": "application/json",
                     "Accept": "application/json", "User-Agent": "LegalCode/1.0"},
        )
        try:
            with urlopen(request, timeout=10) as response:
                if response.status != 201:
                    raise EmailProviderError("Respuesta inesperada de Brevo.")
        except HTTPError as exc:
            logging.getLogger(__name__).warning("Brevo: HTTP %d", exc.code)
            raise EmailProviderError("Brevo rechazo el envio.") from None
        except (URLError, TimeoutError):
            raise EmailProviderError("No fue posible conectar con Brevo.") from None
