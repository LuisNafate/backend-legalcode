from django.test import SimpleTestCase
from django.urls import reverse


class HealthEndpointTests(SimpleTestCase):
    def test_health_is_public_and_returns_service_identity(self):
        response = self.client.get(reverse("health"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"status": "ok", "service": "legalcode-backend"},
        )

    def test_health_rejects_unsupported_method(self):
        response = self.client.post(reverse("health"), data={})

        self.assertEqual(response.status_code, 405)
