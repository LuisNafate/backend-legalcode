import logging
import sys

logger = logging.getLogger(__name__)


class EmailProviderError(Exception):
    pass


class ConsoleEmailProvider:
    """Proveedor solo para desarrollo local: muestra el enlace en la salida estándar.

    La salida sustituye al correo real. El log no incluye el enlace ni el token, porque las
    bitácoras no deben contener tokens (Diseño de BD, p. 30), ni el correo del titular.
    """

    def __init__(self, stream=None):
        self.stream = stream or sys.stdout

    def send_email_verification(
        self, *, email, account_uuid, event_uuid, idempotency_key, verification_url
    ):
        self.stream.write(
            f"[correo local] Verificación de la cuenta {account_uuid}: {verification_url}\n"
        )
        self.stream.flush()
        logger.info(
            "email_verification_requested account_uuid=%s event_uuid=%s idempotency_key=%s",
            account_uuid,
            event_uuid,
            idempotency_key,
        )
