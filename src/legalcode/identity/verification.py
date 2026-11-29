from datetime import timedelta
from uuid import UUID

from django.core import signing
from django.db import connection, transaction
from django.utils.crypto import constant_time_compare, salted_hmac

from .services import VERIFICATION_EVENT_TYPE

VERIFICATION_LIFETIME = timedelta(hours=24)
TOKEN_SALT = "legalcode.email-verification.v1"


def _email_fingerprint(email):
    return salted_hmac(TOKEN_SALT, email.strip().casefold(), algorithm="sha256").hexdigest()


def issue_verification_token(*, email, account_uuid, event_uuid):
    return signing.Signer(salt=TOKEN_SALT).sign_object(
        {
            "account_uuid": str(account_uuid),
            "event_uuid": str(event_uuid),
            "email": _email_fingerprint(email),
        }
    )


def verify_local_email(token):
    try:
        payload = signing.Signer(salt=TOKEN_SALT).unsign_object(token)
        account_uuid = UUID(payload["account_uuid"])
        event_uuid = UUID(payload["event_uuid"])
        fingerprint = payload["email"]
        if not isinstance(fingerprint, str):
            return False
    except (signing.BadSignature, ValueError, AttributeError, TypeError, KeyError):
        return False

    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT account.email, account.status, account.email_verified_at
            FROM user_account AS account
            JOIN outbox_event AS event ON event.aggregate_uuid = account.public_uuid
            WHERE account.public_uuid = %s AND event.event_uuid = %s
              AND event.event_type = %s
              AND event.created_at > statement_timestamp() - %s
            FOR UPDATE OF account
            """,
            [account_uuid, event_uuid, VERIFICATION_EVENT_TYPE, VERIFICATION_LIFETIME],
        )
        account = cursor.fetchone()
        if account is None:
            return False
        email, status, verified_at = account
        if not email or not constant_time_compare(fingerprint, _email_fingerprint(email)):
            return False
        if verified_at is not None:
            return status == "ACTIVE"
        if status != "INACTIVE":
            return False
        cursor.execute(
            """
            UPDATE user_account SET status = 'ACTIVE',
                email_verified_at = statement_timestamp(), updated_at = statement_timestamp()
            WHERE public_uuid = %s
            """,
            [account_uuid],
        )
        return True
