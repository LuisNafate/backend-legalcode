import json
import logging
from html import escape
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.mail import EmailMessage, get_connection

from legalcode.identity.verification import issue_verification_token


class EmailProviderError(Exception):
    pass


def _verification_url(email, account_uuid, event_uuid):
    token = issue_verification_token(email=email, account_uuid=account_uuid, event_uuid=event_uuid)
    query = urlencode({"token": token})
    origin = settings.LEGALCODE_FRONTEND_ORIGIN.rstrip("/")
    return f"{origin}/#/verificar?{query}"


def _verification_body(email, account_uuid, event_uuid):
    url = _verification_url(email, account_uuid, event_uuid)
    return f"Abre este enlace para verificar tu cuenta de LegalCode:\n\n{url}"


def _verification_html(url):
    return f"""<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Verifica tu correo en LegalCode</title>
</head>
<body style="margin:0;background:#f6f8ee;color:#142b23;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
         style="background:#f6f8ee">
    <tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
             style="max-width:520px;background:#fffef9;border:1px solid #d5e4da">
        <tr><td style="padding:20px 24px;background:#142b23;color:#fffef9;
                       font-size:22px;font-weight:bold">LegalCode</td></tr>
        <tr><td style="padding:28px 24px;font-size:16px;line-height:1.5">
          <h1 style="margin:0;font-size:26px;line-height:1.2">Verifica tu correo</h1>
          <p style="margin:16px 0 24px">
            Confirma tu dirección de correo para activar tu cuenta en LegalCode.
          </p>
          <table role="presentation" cellspacing="0" cellpadding="0">
            <tr><td bgcolor="#245a42" style="border-radius:8px">
              <a href="{escape(url, quote=True)}"
                 style="display:inline-block;padding:14px 22px;color:#ffffff;
                        font-weight:bold;text-decoration:none">Verificar mi correo</a>
            </td></tr>
          </table>
          <p style="margin:24px 0 0;font-size:14px;color:#40564b">
            Si no creaste una cuenta en LegalCode, puedes ignorar este correo.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""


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
        url = _verification_url(email, account_uuid, event_uuid)
        self._send(email, event_uuid, "Verifica tu correo en LegalCode",
                   f"Abre este enlace para verificar tu cuenta de LegalCode:\n\n{url}", _verification_html(url))

    def send_password_reset(self, email, event_uuid, url):
        subject = "Restablece tu contraseña de LegalCode"
        body = "Usa este enlace en los próximos 30 minutos para elegir una nueva contraseña."
        footer = "Si no solicitaste el cambio, puedes ignorar este correo."
        html = (f'<h1>LegalCode</h1><p>{body}</p><p><a href="{escape(url, quote=True)}">'
                f'Restablecer contraseña</a></p><p>{footer}</p>')
        self._send(email, event_uuid, subject, f"{body}\n\n{url}\n\n{footer}", html)

    def _send(self, email, event_uuid, subject, text, html):
        if not settings.BREVO_API_KEY or not settings.BREVO_FROM_EMAIL:
            raise EmailProviderError("Falta configurar el remitente o la clave de Brevo.")
        payload = {
            "sender": {"name": "LegalCode", "email": settings.BREVO_FROM_EMAIL},
            "to": [{"email": email}], "subject": subject, "textContent": text,
            "htmlContent": html, "headers": {"idempotencyKey": str(event_uuid)},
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
