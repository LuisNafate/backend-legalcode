from dataclasses import dataclass
from urllib.parse import urlencode

from django.contrib.auth.tokens import default_token_generator
from legalcode.accounts.models import UserAccount
from legalcode.identity.recovery import RESET_EVENT, account_stamp
from .providers import BrevoEmailProvider

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone
from django.utils.module_loading import import_string

from legalcode.identity.services import VERIFICATION_EVENT_TYPE
from legalcode.identity.verification import VERIFICATION_LIFETIME

from .providers import EmailProviderError


class OutboxLeaseLostError(RuntimeError):
    pass


@dataclass(frozen=True)
class ClaimedEvent:
    event_uuid: object
    aggregate_uuid: object
    lease_uuid: object
    created_at: object


def _claim_event(event_type=VERIFICATION_EVENT_TYPE):
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM claim_outbox_event(%s)", [event_type])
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
        event = _claim_event(RESET_EVENT)
        if event is None:
            return "idle"
        return process_reset(event)
    if event.created_at + VERIFICATION_LIFETIME <= timezone.now():
        _finish_event(event, True)
        return "discarded"

    account = _pending_account(event)
    if account is None or account[0] is None or account[1] != "INACTIVE":
        _finish_event(event, True)
        return "discarded"

    provider = provider or build_email_provider()
    try:
        provider.send_email_verification(
            email=account[0],
            account_uuid=event.aggregate_uuid,
            event_uuid=event.event_uuid,
            idempotency_key=str(event.event_uuid),
        )
    except EmailProviderError:
        _finish_event(event, False, "PROVIDER_UNAVAILABLE")
        return "retry"
    except Exception:
        _finish_event(event, False, "PROVIDER_UNAVAILABLE")
        raise

    _finish_event(event, True)
    return "sent"

def process_reset(event):
    account = UserAccount.objects.filter(public_uuid=event.aggregate_uuid, status="ACTIVE").first()
    with connection.cursor() as cursor:
        cursor.execute("SELECT payload->>'stamp' FROM outbox_event WHERE event_uuid=%s", [event.event_uuid])
        stamp = cursor.fetchone()[0]
    if (not account or not account.has_usable_password() or stamp != account_stamp(account)
            or (timezone.now() - event.created_at).total_seconds() >= settings.PASSWORD_RESET_TIMEOUT):
        _finish_event(event, True)
        return "discarded"
    query = urlencode({"account": account.public_uuid, "token": default_token_generator.make_token(account)})
    url = settings.LEGALCODE_FRONTEND_ORIGIN.rstrip("/") + "/#/restablecer?" + query
    try:
        BrevoEmailProvider().send_password_reset(account.email, event.event_uuid, url)
    except EmailProviderError:
        _finish_event(event, False, "PROVIDER_UNAVAILABLE")
        return "retry"
    _finish_event(event, True)
    return "sent"
