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

    def test_identity_draft_is_valid_openapi_and_marked_unimplemented(self):
        draft_path = Path(__file__).resolve().parents[4] / "docs/openapi/identity.v0.yaml"
        schema = yaml.safe_load(draft_path.read_text(encoding="utf-8"))

        self.assertTrue(schema["openapi"].startswith("3."))
        self.assertEqual(schema["info"]["x-legalcode-status"], "draft-not-implemented")
        self.assertIn("/api/v1/identity/registrations/", schema["paths"])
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

    def test_swagger_ui_is_renderable(self):
        response = self.client.get(reverse("swagger-ui"))

        self.assertEqual(response.status_code, 200)
