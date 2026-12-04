import json
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase, override_settings

from legalcode.outbox.providers import ResendEmailProvider


class ResendProviderTests(SimpleTestCase):
    @override_settings(RESEND_API_KEY="test-key", RESEND_FROM_EMAIL="sender@example.test")
    @patch("legalcode.outbox.providers.urlopen")
    def test_uses_event_key_and_same_body_for_retries(self, send):
        send.return_value.__enter__.return_value.status = 200
        event_id = uuid4()
        args = {
            "email": "recipient@example.test",
            "account_uuid": uuid4(),
            "event_uuid": event_id,
            "idempotency_key": str(event_id),
        }
        email = ResendEmailProvider()
        email.send_email_verification(**args)
        email.send_email_verification(**args)
        first, second = (call.args[0] for call in send.call_args_list)
        self.assertEqual(first.get_header("Idempotency-key"), str(event_id))
        self.assertEqual(first.get_header("User-agent"), "LegalCode/1.0")
        self.assertEqual(first.data, second.data)
        data = json.loads(first.data)
        self.assertEqual(data["to"], ["recipient@example.test"])
        self.assertIn("/#/verificar?token=", data["text"])
