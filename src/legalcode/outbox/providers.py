import logging

logger = logging.getLogger(__name__)


class EmailProviderError(Exception):
    pass


class ConsoleEmailProvider:
    def send_email_verification(self, *, email, account_uuid, event_uuid, idempotency_key):
        logger.info(
            "email_verification_requested email=%s account_uuid=%s "
            "event_uuid=%s idempotency_key=%s",
            email,
            account_uuid,
            event_uuid,
            idempotency_key,
        )
