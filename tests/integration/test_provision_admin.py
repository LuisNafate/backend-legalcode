import os
import unittest
import uuid
from io import StringIO

RUN_DB_INTEGRATION = os.getenv("LEGALCODE_RUN_DB_INTEGRATION") == "1"


@unittest.skipUnless(
    RUN_DB_INTEGRATION,
    "define LEGALCODE_RUN_DB_INTEGRATION=1 y usa una base desechable con el DDL completo",
)
class ProvisionAdminIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "legalcode.settings.development")
        os.environ.setdefault("DJANGO_ALLOWED_HOSTS", "testserver,127.0.0.1,localhost")
        os.environ.setdefault(
            "IDEMPOTENCY_HMAC_KEY", "integration-test-hmac-key-at-least-32-bytes"
        )

        import django
        import psycopg

        django.setup()
        cls.psycopg = psycopg
        cls.database_options = {
            "dbname": os.getenv("POSTGRES_DB", "legalcode"),
            "user": os.getenv("POSTGRES_USER", "legalcode_app"),
            "password": os.getenv("POSTGRES_PASSWORD", "legalcode_local"),
            "host": os.getenv("POSTGRES_HOST", "127.0.0.1"),
            "port": os.getenv("POSTGRES_PORT", "5432"),
        }
        if not cls.database_options["dbname"].startswith("legalcode_test"):
            raise RuntimeError("Usa una base PostgreSQL desechable llamada legalcode_test*.")

    def setUp(self):
        self._reset()
        self.terms_uuid, self.purpose_uuid = uuid.uuid4(), uuid.uuid4()
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                """
                INSERT INTO legal_document
                    (public_uuid, doc_type, version, url, sha256, effective_from)
                VALUES (%s, 'TERMS', 'admin-it', 'https://example.test/terms', %s, now())
                """,
                (self.terms_uuid, "a" * 64),
            )
            notice_id = database.execute(
                """
                INSERT INTO legal_document
                    (public_uuid, doc_type, version, url, sha256, effective_from)
                VALUES (%s, 'PRIVACY_NOTICE', 'admin-it', 'https://example.test/privacy', %s, now())
                RETURNING id
                """,
                (uuid.uuid4(), "b" * 64),
            ).fetchone()[0]
            database.execute(
                """
                INSERT INTO processing_purpose
                    (public_uuid, legal_document_id, code, description, purpose_type)
                VALUES (%s, %s, 'ACCOUNT', 'Crear y administrar la cuenta', 'REQUIRED')
                """,
                (self.purpose_uuid, notice_id),
            )

    def tearDown(self):
        self._reset()

    def _reset(self):
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "TRUNCATE django_session, outbox_event, idempotency_record, admin_audit_log, "
                "legal_document, user_account CASCADE"
            )

    def _register(self, email):
        from rest_framework.test import APIClient

        response = APIClient().post(
            "/api/v1/identity/registrations/",
            {
                "email": email,
                "password": "correct-horse-battery-staple",
                "full_name": "Cuenta Ficticia",
                "declares_legal_age": True,
                "terms_document_uuid": str(self.terms_uuid),
                "purposes": [{"purpose_uuid": str(self.purpose_uuid), "granted": True}],
            },
            format="json",
            HTTP_IDEMPOTENCY_KEY=f"registration-{uuid.uuid4()}",
        )
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()["account_uuid"]

    def _roles_and_audits(self, account_uuid):
        with self.psycopg.connect(**self.database_options) as database:
            roles = database.execute(
                """
                SELECT array_agg(role.code ORDER BY role.code) FROM user_account
                JOIN user_role ON user_role.user_id = user_account.id
                JOIN role ON role.id = user_role.role_id WHERE user_account.public_uuid = %s
                """,
                (account_uuid,),
            ).fetchone()[0]
            audits = database.execute(
                "SELECT count(*) FROM admin_audit_log WHERE action = 'PROVISION_ADMIN' "
                "AND entity_uuid = %s",
                (account_uuid,),
            ).fetchone()[0]
        return roles, audits

    def _provision(self, email):
        from django.core.management import call_command

        output = StringIO()
        call_command("provision_admin", email=email, stdout=output)
        return output.getvalue()

    def test_provisions_once_and_public_registration_stays_user(self):
        from django.core.management.base import CommandError

        email = "primera.admin@example.test"
        account_uuid = self._register(email)
        self.assertEqual(self._roles_and_audits(account_uuid), (["USER"], 0))
        with self.assertRaisesRegex(CommandError, "INACTIVE"):
            self._provision(email)

        # El correo se confirma por el flujo de verificación; aquí se simula su efecto.
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "UPDATE user_account SET status = 'ACTIVE', email_verified_at = now() "
                "WHERE public_uuid = %s",
                (account_uuid,),
            )

        output = self._provision("  Primera.Admin@Example.test ")
        self.assertIn("aprovisionada con el rol ADMIN", output)
        self.assertEqual(self._roles_and_audits(account_uuid), (["ADMIN", "USER"], 1))
        self.assertIn("sin cambios", self._provision(email))
        self.assertEqual(self._roles_and_audits(account_uuid), (["ADMIN", "USER"], 1))

        other_uuid = self._register("estudiante.publica@example.test")
        self.assertEqual(self._roles_and_audits(other_uuid), (["USER"], 0))

    def test_unknown_email_is_reported_without_changes(self):
        from django.core.management.base import CommandError

        with self.assertRaisesRegex(CommandError, "No existe una cuenta"):
            self._provision("nadie@example.test")
        with self.psycopg.connect(**self.database_options) as database:
            self.assertEqual(
                database.execute("SELECT count(*) FROM admin_audit_log").fetchone()[0], 0
            )
