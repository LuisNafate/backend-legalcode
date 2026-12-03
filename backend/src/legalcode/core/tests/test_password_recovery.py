from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.tokens import default_token_generator
from django.test import SimpleTestCase, override_settings

from legalcode.accounts.models import UserAccount
from legalcode.identity.recovery import PasswordInput, account_stamp


class PasswordRecoveryTests(SimpleTestCase):
    def setUp(self):
        self.account = UserAccount(id=7, public_uuid=uuid4(), email="test@example.org", status="ACTIVE")
        self.account.set_password("initial-password")

    def test_change_invalidates_link_session_and_queued_recipient(self):
        token = default_token_generator.make_token(self.account)
        session = self.account.get_session_auth_hash()
        stamp = account_stamp(self.account)
        self.assertTrue(default_token_generator.check_token(self.account, token))
        self.account.set_password("replacement-password")
        self.assertFalse(default_token_generator.check_token(self.account, token))
        self.assertNotEqual(session, self.account.get_session_auth_hash())
        self.assertNotEqual(stamp, account_stamp(self.account))

    @override_settings(PASSWORD_RESET_TIMEOUT=1800)
    def test_expired_and_changed_email(self):
        moment = datetime(2026, 12, 1, 10)
        with patch.object(default_token_generator, "_now", return_value=moment):
            token = default_token_generator.make_token(self.account)
        with patch.object(default_token_generator, "_now", return_value=moment + timedelta(minutes=31)):
            self.assertFalse(default_token_generator.check_token(self.account, token))
        with patch.object(default_token_generator, "_now", return_value=moment):
            self.account.email = "changed@example.org"
            self.assertFalse(default_token_generator.check_token(self.account, token))

    def test_new_password_obeys_registration_minimum(self):
        data = {"token": "unused", "account": self.account.public_uuid, "password": "short"}
        self.assertFalse(PasswordInput(data=data).is_valid())

from django.db import connection
from django.test import TransactionTestCase
from django.utils import timezone


class ResetEndpointTests(TransactionTestCase):
    def setUp(self):
        self.created = UserAccount._meta.db_table not in connection.introspection.table_names()
        if self.created:
            with connection.schema_editor() as editor:
                editor.create_model(UserAccount)
            self.addCleanup(self.drop_account_table)
        self.account = UserAccount.objects.create_user(
            "reset-test@example.org", "old-password-01", full_name="Prueba",
            status="ACTIVE", adult_declared_at=timezone.now(),
        )
        self.addCleanup(self.account.delete)

    def drop_account_table(self):
        with connection.schema_editor() as editor:
            editor.delete_model(UserAccount)

    def test_account_can_reset_once(self):
        payload = {"account": str(self.account.public_uuid),
                   "token": default_token_generator.make_token(self.account),
                   "password": "replacement-password"}
        endpoint = "/api/v1/identity/password-reset/confirm/"
        self.assertEqual(self.client.post(endpoint, payload, content_type="application/json").status_code, 204)
        self.account.refresh_from_db()
        self.assertTrue(self.account.check_password(payload["password"]))
        self.assertEqual(self.client.post(endpoint, payload, content_type="application/json").status_code, 400)

    def test_unregistered_address_receives_generic_acknowledgment(self):
        response = self.client.post("/api/v1/identity/password-reset/",
                                    {"email": "missing@example.org"}, content_type="application/json")
        self.assertEqual(response.status_code, 202)
