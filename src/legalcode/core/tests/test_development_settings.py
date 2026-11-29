import json
import os
import subprocess
import sys

from django.test import SimpleTestCase

READ_SETTINGS = (
    "import json, legalcode.settings.development as s;"
    "print(json.dumps(s.CSRF_TRUSTED_ORIGINS))"
)


def load_development_settings(frontend_origin):
    """Importa la configuración de desarrollo en un proceso aparte con el origen indicado."""
    env = {**os.environ, "LEGALCODE_FRONTEND_ORIGIN": frontend_origin}
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [*sys.path, env.get("PYTHONPATH")]))
    return subprocess.run(
        [sys.executable, "-c", READ_SETTINGS], env=env, capture_output=True, text=True, check=False
    )


class DevelopmentCsrfTrustedOriginsTests(SimpleTestCase):
    def test_trusts_only_the_configured_frontend_origin(self):
        for origin in ("http://localhost:5173", "http://localhost:5174", "http://127.0.0.1:4173"):
            with self.subTest(origin=origin):
                result = load_development_settings(origin)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout), [origin])

    def test_normalizes_a_trailing_slash(self):
        result = load_development_settings("http://localhost:5174/")

        self.assertEqual(json.loads(result.stdout), ["http://localhost:5174"])

    def test_rejects_values_that_are_not_an_origin(self):
        for value in ("http://localhost:5173/app", "localhost:5173", "http://*", "ftp://localhost"):
            with self.subTest(value=value):
                result = load_development_settings(value)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("LEGALCODE_FRONTEND_ORIGIN", result.stderr)
