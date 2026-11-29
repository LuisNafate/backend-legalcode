"""Verificación de correo con token firmado y con vencimiento.

El token usa la firma con marca de tiempo de Django (SECRET_KEY + salt propio) y lleva el
UUID público de la cuenta y una huella HMAC del correo. No se guarda en la BD: si el correo
cambia, la huella deja de coincidir y el enlace queda invalidado. La fecha de emisión es la del
evento de outbox, de modo que los reintentos del worker producen el mismo enlace.

Los tokens no deben escribirse en bitácoras (Diseño de BD, p. 30).
"""

import hmac
import uuid
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import quote

from django.conf import settings
from django.core import signing
from django.db import connection, transaction
from django.utils.crypto import salted_hmac

from .services import IdentityServiceError

TOKEN_SALT = "legalcode.identity.email-verification"
EMAIL_FINGERPRINT_SALT = "legalcode.identity.email-verification.email"


class EmailVerificationError(IdentityServiceError):
    pass


class InvalidVerificationTokenError(EmailVerificationError):
    def __init__(self):
        super().__init__(
            "INVALID_VERIFICATION_TOKEN", "El enlace de verificación no es válido.", 400
        )


class ExpiredVerificationTokenError(EmailVerificationError):
    def __init__(self):
        super().__init__(
            "VERIFICATION_TOKEN_EXPIRED", "El enlace de verificación ya venció.", 410
        )


class AccountNotVerifiableError(EmailVerificationError):
    def __init__(self):
        super().__init__(
            "ACCOUNT_NOT_VERIFIABLE", "La cuenta no admite verificación de correo.", 409
        )


@dataclass(frozen=True)
class EmailVerificationResult:
    account_uuid: uuid.UUID
    already_verified: bool


class _IssuedAtSigner(signing.TimestampSigner):
    def __init__(self, *, issued_at, **kwargs):
        super().__init__(**kwargs)
        self._issued_at = issued_at

    def timestamp(self):
        return signing.b62_encode(int(self._issued_at.timestamp()))


def _email_fingerprint(email):
    return salted_hmac(EMAIL_FINGERPRINT_SALT, email.casefold(), algorithm="sha256").hexdigest()[
        :32
    ]


def make_verification_token(account_uuid, email, issued_at: datetime):
    signer = _IssuedAtSigner(issued_at=issued_at, salt=TOKEN_SALT)
    return signer.sign_object(
        {"a": str(account_uuid), "e": _email_fingerprint(email)}, compress=True
    )


def build_verification_url(token):
    return settings.EMAIL_VERIFICATION_URL.format(token=quote(token, safe=""))


def read_verification_token(token):
    """Devuelve (account_uuid, huella_de_correo) o lanza un error del dominio."""
    try:
        data = signing.TimestampSigner(salt=TOKEN_SALT).unsign_object(
            token, max_age=settings.EMAIL_VERIFICATION_MAX_AGE_SECONDS
        )
    except signing.SignatureExpired as error:
        raise ExpiredVerificationTokenError() from error
    except signing.BadSignature as error:
        raise InvalidVerificationTokenError() from error
    try:
        return uuid.UUID(data["a"]), str(data["e"])
    except (KeyError, TypeError, ValueError) as error:
        raise InvalidVerificationTokenError() from error


def verify_email(token):
    account_uuid, fingerprint = read_verification_token(token)
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute(
            "SELECT id, email, status FROM user_account WHERE public_uuid = %s FOR UPDATE",
            [account_uuid],
        )
        row = cursor.fetchone()
        if row is None or row[1] is None:
            raise InvalidVerificationTokenError()
        account_id, email, status = row
        if not hmac.compare_digest(_email_fingerprint(email), fingerprint):
            raise InvalidVerificationTokenError()
        if status == "ACTIVE":
            return EmailVerificationResult(account_uuid, already_verified=True)
        if status != "INACTIVE":
            raise AccountNotVerifiableError()
        cursor.execute(
            "UPDATE user_account SET status = 'ACTIVE' WHERE id = %s AND status = 'INACTIVE'",
            [account_id],
        )
        return EmailVerificationResult(account_uuid, already_verified=False)
