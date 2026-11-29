import uuid
from datetime import UTC, datetime, timedelta
from io import StringIO
from urllib.parse import parse_qs, urlsplit

from django.test import SimpleTestCase, override_settings

from legalcode.identity.verification import (
    ExpiredVerificationTokenError,
    InvalidVerificationTokenError,
    _email_fingerprint,
    build_verification_url,
    make_verification_token,
    read_verification_token,
)
from legalcode.outbox.providers import ConsoleEmailProvider


@override_settings(
    EMAIL_VERIFICATION_MAX_AGE_SECONDS=3600,
    EMAIL_VERIFICATION_URL="http://frontend.test/#/verificar-correo?token={token}",
)
class VerificationTokenTests(SimpleTestCase):
    account_uuid = uuid.UUID("60000000-0000-4000-8000-000000000001")
    email = "persona@example.test"

    def test_round_trip_returns_account_and_email_fingerprint(self):
        token = make_verification_token(self.account_uuid, self.email, datetime.now(UTC))

        self.assertEqual(
            read_verification_token(token), (self.account_uuid, _email_fingerprint(self.email))
        )
        self.assertNotIn(self.email, token)

    def test_same_event_time_produces_the_same_token(self):
        issued_at = datetime.now(UTC)

        self.assertEqual(
            make_verification_token(self.account_uuid, self.email, issued_at),
            make_verification_token(self.account_uuid, self.email, issued_at),
        )

    def test_expired_token_is_rejected(self):
        token = make_verification_token(
            self.account_uuid, self.email, datetime.now(UTC) - timedelta(seconds=3601)
        )

        with self.assertRaises(ExpiredVerificationTokenError) as raised:
            read_verification_token(token)
        self.assertEqual((raised.exception.code, raised.exception.http_status), (
            "VERIFICATION_TOKEN_EXPIRED", 410))

    def test_tampered_or_foreign_tokens_are_invalid(self):
        token = make_verification_token(self.account_uuid, self.email, datetime.now(UTC))
        tampered = token[:-1] + ("A" if token[-1] != "A" else "B")

        for candidate in (tampered, "no-es-un-token", ""):
            with self.subTest(candidate=candidate[:12]):
                with self.assertRaises(InvalidVerificationTokenError):
                    read_verification_token(candidate)

    def test_email_fingerprint_changes_with_the_email(self):
        self.assertEqual(
            _email_fingerprint("Persona@Example.test"), _email_fingerprint(self.email)
        )
        self.assertNotEqual(
            _email_fingerprint("otra@example.test"), _email_fingerprint(self.email)
        )

    def test_url_carries_the_encoded_token(self):
        token = make_verification_token(self.account_uuid, self.email, datetime.now(UTC))
        url = build_verification_url(token)

        fragment_query = urlsplit(urlsplit(url).fragment).query
        self.assertEqual(parse_qs(fragment_query)["token"], [token])

    def test_console_provider_writes_the_link_without_the_email(self):
        stream = StringIO()
        ConsoleEmailProvider(stream=stream).send_email_verification(
            email=self.email,
            account_uuid=self.account_uuid,
            event_uuid=uuid.uuid4(),
            idempotency_key="key",
            verification_url="http://frontend.test/#/verificar-correo?token=abc",
        )

        output = stream.getvalue()
        self.assertIn("http://frontend.test/#/verificar-correo?token=abc", output)
        self.assertNotIn(self.email, output)
