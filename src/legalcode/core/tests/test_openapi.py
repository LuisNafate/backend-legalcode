from pathlib import Path

import yaml
from django.test import SimpleTestCase
from django.urls import reverse


class OpenApiTests(SimpleTestCase):
    def test_generated_schema_contains_health_operation(self):
        response = self.client.get(reverse("openapi-schema"), HTTP_ACCEPT="application/json")

        self.assertEqual(response.status_code, 200)
        schema = response.json()
        self.assertEqual(schema["openapi"], "3.0.3")
        self.assertIn("/api/v1/health/", schema["paths"])

    def test_identity_registration_contract_is_closed(self):
        draft_path = Path(__file__).resolve().parents[4] / "docs/openapi/identity.v0.yaml"
        schema = yaml.safe_load(draft_path.read_text(encoding="utf-8"))

        self.assertTrue(schema["openapi"].startswith("3."))
        self.assertEqual(
            schema["info"]["x-legalcode-status"], "registration-and-email-verification-implemented"
        )
        self.assertIn("/api/v1/identity/registration-options/", schema["paths"])
        self.assertIn("/api/v1/identity/registrations/", schema["paths"])
        self.assertIn("/api/v1/identity/email-verifications/", schema["paths"])
        verification_schema = schema["components"]["schemas"]["EmailVerificationResult"]
        self.assertEqual(
            set(verification_schema["required"]), {"account_uuid", "status", "already_verified"}
        )
        created_schema = schema["components"]["schemas"]["RegistrationCreated"]
        self.assertEqual(created_schema["required"], ["account_uuid"])
        self.assertEqual(set(created_schema["properties"]), {"account_uuid"})
        self.assertEqual(
            schema["components"]["schemas"]["LegalDocument"]["properties"]["document_uuid"][
                "format"
            ],
            "uuid",
        )
        self.assertEqual(
            schema["components"]["schemas"]["ProcessingPurpose"]["properties"][
                "purpose_uuid"
            ]["format"],
            "uuid",
        )

    def test_generated_schema_contains_registration_operations(self):
        response = self.client.get(reverse("openapi-schema"), HTTP_ACCEPT="application/json")

        self.assertEqual(response.status_code, 200)
        paths = response.json()["paths"]
        self.assertIn("/api/v1/identity/registration-options/", paths)
        self.assertIn("/api/v1/identity/registrations/", paths)
        self.assertIn("/api/v1/identity/email-verifications/", paths)

    def test_swagger_ui_is_renderable(self):
        response = self.client.get(reverse("swagger-ui"))

        self.assertEqual(response.status_code, 200)
