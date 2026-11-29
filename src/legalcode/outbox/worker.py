from dataclasses import dataclass

from django.conf import settings
from django.db import connection, transaction
from django.utils.module_loading import import_string

from legalcode.identity.services import VERIFICATION_EVENT_TYPE
from legalcode.identity.verification import build_verification_url, make_verification_token

from .providers import EmailProviderError


class OutboxLeaseLostError(RuntimeError):
    pass


@dataclass(frozen=True)
class ClaimedEvent:
    event_uuid: object
    aggregate_uuid: object
    lease_uuid: object
    created_at: object


def _claim_event():
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM claim_outbox_event(%s)", [VERIFICATION_EVENT_TYPE])
            row = cursor.fetchone()
            if row is None:
                return None
            columns = [column.name for column in cursor.description]
            event = dict(zip(columns, row, strict=True))
            return ClaimedEvent(
                event_uuid=event["event_uuid"],
                aggregate_uuid=event["aggregate_uuid"],
                lease_uuid=event["lease_uuid"],
                created_at=event["created_at"],
            )


def _finish_event(event, succeeded, error_code=None):
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT finish_outbox_event(%s, %s, %s, %s)",
                [event.event_uuid, event.lease_uuid, succeeded, error_code],
            )
            finished = cursor.fetchone()[0]
    if not finished:
        raise OutboxLeaseLostError(f"La reserva de {event.event_uuid} ya no es válida")


def _pending_account(event):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT email, status FROM user_account WHERE public_uuid = %s",
            [event.aggregate_uuid],
        )
        return cursor.fetchone()


def build_email_provider():
    provider_class = import_string(settings.EMAIL_VERIFICATION_PROVIDER)
    return provider_class()


def process_one(provider=None):
    event = _claim_event()
    if event is None:
        return "idle"

    account = _pending_account(event)
    if account is None or account[0] is None or account[1] != "INACTIVE":
        _finish_event(event, True)
        return "discarded"

    # Emitido con la fecha del evento: cada reintento produce el mismo enlace.
    token = make_verification_token(event.aggregate_uuid, account[0], event.created_at)
    provider = provider or build_email_provider()
    try:
        provider.send_email_verification(
            email=account[0],
            account_uuid=event.aggregate_uuid,
            event_uuid=event.event_uuid,
            idempotency_key=str(event.event_uuid),
            verification_url=build_verification_url(token),
        )
    except EmailProviderError:
        _finish_event(event, False, "PROVIDER_UNAVAILABLE")
        return "retry"
    except Exception:
        _finish_event(event, False, "PROVIDER_UNAVAILABLE")
        raise

    _finish_event(event, True)
    return "sent"
