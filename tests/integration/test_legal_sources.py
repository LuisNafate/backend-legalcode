import json
import os
import tempfile
import unittest
import uuid
from io import StringIO
from pathlib import Path

RUN_DB_INTEGRATION = os.getenv("LEGALCODE_RUN_DB_INTEGRATION") == "1"


@unittest.skipUnless(
    RUN_DB_INTEGRATION,
    "define LEGALCODE_RUN_DB_INTEGRATION=1 y usa una base desechable con el DDL completo",
)
class LoadLegalSourcesIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "legalcode.settings.development")
        os.environ.setdefault("DJANGO_ALLOWED_HOSTS", "testserver,127.0.0.1,localhost")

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
        self.directory = tempfile.TemporaryDirectory()
        with self.psycopg.connect(**self.database_options) as database:
            for code in ("LFDA", "LFEA"):
                database.execute(
                    "INSERT INTO legal_code VALUES "
                    "(%s, %s, 'LAW', 'coral', 'https://example.test') ON CONFLICT DO NOTHING",
                    (code, f"Ley ficticia {code}"),
                )
            for email, roles in (("admin@example.test", ("USER", "ADMIN")),
                                 ("usuaria@example.test", ("USER",))):
                account_id = database.execute(
                    """
                    INSERT INTO user_account(public_uuid, email, full_name, password_hash,
                        adult_declared_at, status)
                    VALUES (%s, %s, 'Cuenta Ficticia', '!ficticia', now(), 'ACTIVE') RETURNING id
                    """,
                    (uuid.uuid4(), email),
                ).fetchone()[0]
                database.execute(
                    "INSERT INTO user_role(user_id, role_id) SELECT %s, id FROM role "
                    "WHERE code = ANY(%s)",
                    (account_id, list(roles)),
                )

    def tearDown(self):
        self.directory.cleanup()
        self._reset()

    def _reset(self):
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("TRUNCATE legal_source, import_batch, user_account CASCADE")

    def _delete_course(self, course_uuid):
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("DELETE FROM course WHERE public_uuid = %s", (course_uuid,))

    def _file(self, rows, name="fuentes.json"):
        path = Path(self.directory.name) / name
        path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        return str(path)

    def _load(self, path, uploaded_by="admin@example.test", **options):
        from django.core.management import call_command

        output = StringIO()
        call_command("load_legal_sources", path, uploaded_by=uploaded_by, stdout=output, **options)
        return output.getvalue()

    def _state(self):
        with self.psycopg.connect(**self.database_options) as database:
            sources = database.execute(
                "SELECT legal_code, article, revision, status FROM legal_source "
                "ORDER BY legal_code, article, revision"
            ).fetchall()
            batches = database.execute(
                "SELECT content_type, status, total_rows FROM import_batch ORDER BY id"
            ).fetchall()
        return sources, batches

    @staticmethod
    def _row(code="LFDA", article="Artículo 13", **changes):
        row = {
            "legalCode": code, "article": article,
            "didacticSummary": "Resumen ficticio para pruebas.",
            "officialUrl": "https://example.test/ley", "retrievedAt": "2026-11-01",
            "effectiveFrom": "2020-01-01",
        }
        row.update(changes)
        return row

    def test_loads_repeats_and_publishes_new_revisions(self):
        from django.core.management.base import CommandError

        path = self._file([self._row(), self._row("LFEA", "Artículo 7")])

        self.assertIn("Simulación sin escribir: 2 nuevas", self._load(path, dry_run=True))
        self.assertEqual(self._state(), ([], []))

        self.assertIn("2 nuevas, 0 sin cambios", self._load(path))
        self.assertEqual(self._state(), (
            [("LFDA", "Artículo 13", 1, "PUBLISHED"), ("LFEA", "Artículo 7", 1, "PUBLISHED")],
            [("LEGAL_SOURCE", "APPLIED", 2)],
        ))

        self.assertIn("Sin cambios: 0 nuevas, 2 sin cambios", self._load(path))
        self.assertEqual(len(self._state()[1]), 1)  # La repetición no crea otro lote.

        changed = self._file([self._row(didacticSummary="Resumen corregido.")], "cambio.json")
        with self.assertRaisesRegex(CommandError, "usa revision 2"):
            self._load(changed)

        revision = self._file(
            [self._row(didacticSummary="Resumen corregido.", revision=2)], "r2.json"
        )
        self.assertIn(
            "1 nuevas, 0 sin cambios, 1 revisiones anteriores sustituidas", self._load(revision)
        )
        sources, batches = self._state()
        self.assertEqual(sources[:2], [
            ("LFDA", "Artículo 13", 1, "SUPERSEDED"), ("LFDA", "Artículo 13", 2, "PUBLISHED"),
        ])
        self.assertEqual(len(batches), 2)

    def test_reports_failing_rows_and_writes_nothing(self):
        from django.core.management.base import CommandError

        path = self._file([
            self._row(),
            self._row("XYZ", "Artículo 1"),
            self._row(article="Artículo 20", officialUrl="sin-url"),
        ])
        with self.assertRaises(CommandError) as raised:
            self._load(path)
        message = str(raised.exception)
        self.assertIn("Fila 3 (LFDA · Artículo 20): officialUrl", message)
        self.assertEqual(self._state(), ([], []))

        unknown_code = self._file([self._row(), self._row("XYZ", "Artículo 1")], "codigo.json")
        expected = r"Fila 2 \(XYZ · Artículo 1\): legalCode no existe"
        with self.assertRaisesRegex(CommandError, expected):
            self._load(unknown_code)
        self.assertEqual(self._state(), ([], []))

        with self.assertRaisesRegex(CommandError, "rol ADMIN"):
            self._load(self._file([self._row()], "ok.json"), uploaded_by="usuaria@example.test")
        self.assertEqual(self._state(), ([], []))

    def test_loaded_source_is_offered_by_the_course_editor(self):
        from rest_framework.test import APIClient

        from legalcode.identity.sessions import establish_session

        self._load(self._file([self._row()]))
        course_uuid = uuid.uuid4()
        with self.psycopg.connect(**self.database_options) as database:
            created = database.execute(
                "INSERT INTO course(public_uuid, code, title, description) "
                "VALUES (%s, 'LFDA', 'Curso ficticio', 'Descripción ficticia') "
                "ON CONFLICT DO NOTHING RETURNING id",
                (course_uuid,),
            ).fetchone()
            admin_uuid = database.execute(
                "SELECT public_uuid FROM user_account WHERE email = 'admin@example.test'"
            ).fetchone()[0]
        if created:  # Solo se borra el curso que creó esta prueba.
            self.addCleanup(self._delete_course, course_uuid)
        from django.conf import settings

        from legalcode.accounts.models import UserAccount

        client = APIClient()
        session = client.session
        establish_session(session, UserAccount.objects.get(public_uuid=admin_uuid))
        session.save()
        client.cookies[settings.SESSION_COOKIE_NAME] = session.session_key
        response = client.get("/api/v1/admin/content/")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn("Artículo 13", json.dumps(response.json(), ensure_ascii=False))
