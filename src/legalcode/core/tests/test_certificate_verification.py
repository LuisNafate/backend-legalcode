from datetime import UTC, datetime
from unittest.mock import MagicMock, patch
from uuid import uuid4

from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory

from legalcode.core import certificates as cert


class CertificateVerificationViewTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.identifier = uuid4()
        self.row = [
            self.identifier, "LC-2026-000234", "VALID", "Abril", "Privacidad y datos personales",
            "LFPDPPP", uuid4(), 2, datetime(2026, 12, 3, 18, 30, tzinfo=UTC),
            "certificates/test.pdf", "a" * 64,
        ]

    def respond(self, accept, row):
        request = self.factory.get("/api/v1/certificates/x/verification/", HTTP_ACCEPT=accept)
        cursor = MagicMock()
        cursor.fetchone.return_value = row
        with patch.object(cert, "connection") as db:
            db.cursor.return_value.__enter__.return_value = cursor
            return cert.CertificateVerificationView.as_view()(request, self.identifier)

    def test_browser_reads_the_certificate_in_words(self):
        response = self.respond("text/html,application/xhtml+xml,*/*;q=0.8", self.row)
        page = response.content.decode()
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/html", response["Content-Type"])
        self.assertIn("Constancia válida", page)
        self.assertIn("Esta constancia fue emitida por LegalCode.", page)
        self.assertIn("Privacidad y datos personales", page)
        self.assertIn("LC-2026-000234", page)
        self.assertIn("Versión del curso", page)
        self.assertIn("3 de diciembre de 2026", page)

    def test_api_client_keeps_the_json_response(self):
        response = self.respond("application/json", self.row)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {
                "folio": "LC-2026-000234",
                "status": "VALID",
                "courseTitle": "Privacidad y datos personales",
                "courseVersionNumber": 2,
                "issuedAt": self.row[8],
            },
        )

    def test_client_without_preference_keeps_the_json_response(self):
        response = self.respond("*/*", self.row)
        self.assertEqual(response.data["folio"], "LC-2026-000234")

    def test_replaced_certificate_explains_itself(self):
        self.row[2] = "REPLACED"
        page = self.respond("text/html", self.row).content.decode()
        self.assertIn("Constancia reemplazada", page)
        self.assertIn("constancia nueva", page)

    def test_unknown_certificate_answers_the_browser_with_a_page(self):
        response = self.respond("text/html", None)
        self.assertEqual(response.status_code, 404)
        self.assertIn("No encontramos esta constancia", response.content.decode())

    def test_unknown_certificate_answers_the_api_with_404(self):
        response = self.respond("application/json", None)
        self.assertEqual(response.status_code, 404)
