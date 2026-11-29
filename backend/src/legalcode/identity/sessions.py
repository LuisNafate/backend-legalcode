import json
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password, is_password_usable, make_password
from django.db import connection, transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework.authentication import SessionAuthentication

from legalcode.accounts.models import UserAccount

from .services import IdentityServiceError, _reserve_or_replay

LOGIN_SCOPE = "identity.login"
MAX_LOGIN_FAILURES = 5
LOCK_DURATION = timedelta(minutes=15)
SESSION_ACCOUNT = "legalcode_account_uuid"
SESSION_HASH = "legalcode_account_hash"
SESSION_ISSUED = "legalcode_session_issued"


def _invalid_login():
    return IdentityServiceError(
        "INVALID_CREDENTIALS", "El correo o la contraseña no coinciden.", 401
    )


def _verify_password(account, password):
    if account is None or not is_password_usable(account.password):
        make_password(password)
        return False
    return check_password(password, account.password)


def _eligible(account, now):
    return account is not None and account.is_active and (
        account.locked_until is None or account.locked_until <= now
    )


def authenticate_local(email, password, idempotency_key):
    email = email.strip().casefold()
    canonical = json.dumps([email, password], ensure_ascii=False, separators=(",", ":")).encode()
    with transaction.atomic(), connection.cursor() as cursor:
        key_hash, replay = _reserve_or_replay(
            cursor, idempotency_key, canonical, scope=LOGIN_SCOPE, success_status=200
        )
        account = UserAccount.objects.select_for_update().filter(email=email).first()
        now = timezone.now()
        allowed = _verify_password(account, password) and _eligible(account, now)
        if replay:
            return account if allowed and account.public_uuid == replay.account_uuid else None

        if _eligible(account, now):
            count = 0 if account.locked_until is not None else account.failed_login_count
            account.failed_login_count = 0 if allowed else min(MAX_LOGIN_FAILURES, count + 1)
            account.locked_until = (
                now + LOCK_DURATION if account.failed_login_count >= MAX_LOGIN_FAILURES else None
            )
            fields = ["failed_login_count", "locked_until", "updated_at"]
            if allowed:
                account.last_login = account.last_activity_at = now
                fields.extend(["last_login", "last_activity_at"])
            account.save(update_fields=fields)

        cursor.execute(
            """
            UPDATE idempotency_record SET status = %s, resource_public_uuid = %s,
                http_status = %s, error_code = %s
            WHERE scope = %s AND key_hash = %s
            """,
            [
                "COMPLETED" if allowed else "FAILED",
                account.public_uuid if allowed else None,
                200 if allowed else 401,
                None if allowed else "INVALID_CREDENTIALS",
                LOGIN_SCOPE,
                key_hash,
            ],
        )
    return account if allowed else None


def session_account(session):
    public_uuid = session.get(SESSION_ACCOUNT)
    if not public_uuid:
        return None
    account = UserAccount.objects.filter(public_uuid=public_uuid, status="ACTIVE").first()
    if account is None or not constant_time_compare(
        session.get(SESSION_HASH, ""), account.get_session_auth_hash()
    ):
        session.flush()
        return None
    return account


def establish_session(session, account):
    if session.get(SESSION_ACCOUNT) != str(account.public_uuid):
        session.flush()
    if session.get(SESSION_HASH) != account.get_session_auth_hash():
        session.cycle_key()
        session[SESSION_ISSUED] = timezone.now().isoformat()
    session[SESSION_ACCOUNT] = str(account.public_uuid)
    session[SESSION_HASH] = account.get_session_auth_hash()


def session_payload(session, account):
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT EXISTS (
                SELECT 1 FROM user_role JOIN role ON role.id = user_role.role_id
                WHERE user_role.user_id = %s AND role.code = 'ADMIN'
            )
            """,
            [account.pk],
        )
        is_admin = cursor.fetchone()[0]
    return {
        "user": {
            "publicId": account.public_uuid,
            "fullName": account.full_name,
            "email": account.email,
            "role": "ADMIN" if is_admin else "USER",
        },
        "issuedAt": session[SESSION_ISSUED],
    }


class LegalCodeSessionAuthentication(SessionAuthentication):
    def authenticate(self, request):
        account = session_account(request.session)
        if account is None:
            return None
        self.enforce_csrf(request)
        return account, None


class LegalCodeSessionSchema(OpenApiAuthenticationExtension):
    target_class = LegalCodeSessionAuthentication
    name = "legalcodeSession"

    def get_security_definition(self, auto_schema):
        return {"type": "apiKey", "in": "cookie", "name": settings.SESSION_COOKIE_NAME}
