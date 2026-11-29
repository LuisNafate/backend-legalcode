from urllib.parse import urlencode

from django.conf import settings
from django.core.mail import EmailMessage, get_connection

from legalcode.identity.verification import issue_verification_token


class EmailProviderError(Exception):
    pass


class ConsoleEmailProvider:
    def send_email_verification(self, *, email, account_uuid, event_uuid, idempotency_key):
        if not settings.DEBUG:
            raise EmailProviderError("El proveedor de consola solo está disponible en desarrollo.")
        token = issue_verification_token(
            email=email, account_uuid=account_uuid, event_uuid=event_uuid
        )
        link = (
            f"{settings.LEGALCODE_FRONTEND_ORIGIN.rstrip('/')}/#/verificar?"
            f"{urlencode({'token': token})}"
        )
        EmailMessage(
            subject="Verifica tu correo en LegalCode",
            body=f"Abre este enlace para verificar tu cuenta de LegalCode:\n\n{link}",
            to=["dev-verification@example.test"],
            headers={"Message-ID": f"<legalcode-verification-{idempotency_key}@example.test>"},
            connection=get_connection("django.core.mail.backends.console.EmailBackend"),
        ).send()
