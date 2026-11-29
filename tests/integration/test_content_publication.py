import csv
import io
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4


@unittest.skipUnless(
    os.getenv("LEGALCODE_RUN_DB_INTEGRATION") == "1" and os.getenv("LEGALCODE_TEST_MONGO_URI"),
    "Requiere PostgreSQL y MongoDB de pruebas",
)
class ContentPublicationIntegrationTests(unittest.TestCase):
    def test_admin_publishes_only_complete_and_consistent_batches(self):
        import django

        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "legalcode.settings.development")
        os.environ.setdefault("DJANGO_ALLOWED_HOSTS", "testserver,127.0.0.1,localhost")
        os.environ.setdefault("IDEMPOTENCY_HMAC_KEY", "integration-test-hmac-key-at-least-32-bytes")
        django.setup()

        from django.conf import settings
        from django.db import connection
        from django.test import override_settings
        from pymongo import MongoClient
        from pymongo.errors import PyMongoError
        from rest_framework.test import APIClient

        from legalcode.accounts.models import UserAccount
        from legalcode.core.content_admin import _insert_or_verify
        from legalcode.identity.sessions import establish_session

        if not connection.settings_dict["NAME"].startswith("legalcode_test"):
            raise RuntimeError("Usa una base PostgreSQL desechable llamada legalcode_test*.")

        with connection.cursor() as cursor:
            cursor.execute("""
                INSERT INTO user_account(
                    public_uuid,email,full_name,password_hash,adult_declared_at,status)
                VALUES (%s,%s,'Persona de prueba','!',now(),'ACTIVE') RETURNING id
                """, [uuid4(), f"{uuid4()}@example.test"],
            )
            account_id = cursor.fetchone()[0]
            cursor.execute("""
                INSERT INTO legal_code VALUES ('LFEA','Código de prueba','LAW','green',
                    'https://example.test') ON CONFLICT DO NOTHING
                """,
            )
            course, source = uuid4(), uuid4()
            cursor.execute("""
                INSERT INTO course(public_uuid,code,title,description)
                VALUES (%s,'LFEA','Curso de prueba','Curso de integración')
                """, [course],
            )
            cursor.execute("""
                INSERT INTO legal_source(public_uuid,revision,legal_code,article,didactic_summary,
                    official_url,retrieved_at,checksum,effective_from,status)
                VALUES (%s,1,'LFEA','Artículo de prueba','Fuente de integración',
                    'https://example.test',CURRENT_DATE,%s,CURRENT_DATE,'PUBLISHED')
                """, [source, "a" * 64],
            )

        def clean_postgres():
            with connection.cursor() as cursor:
                cursor.execute("""
                    TRUNCATE course, document_revision_registry, legal_source, user_account,
                        django_session, idempotency_record CASCADE
                    """)

        self.addCleanup(clean_postgres)
        client = APIClient(enforce_csrf_checks=True)
        session = client.session
        establish_session(session, UserAccount.objects.get(pk=account_id))
        session.save()
        client.cookies[settings.SESSION_COOKIE_NAME] = session.session_key
        client.get("/api/v1/identity/session/")
        csrf = client.cookies["csrftoken"].value
        endpoint = "/api/v1/admin/content/"
        self.assertEqual(client.get(endpoint).status_code, 403)
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO user_role (user_id,role_id) SELECT %s,id FROM role WHERE code='ADMIN'",
                [account_id],
            )
        listed = client.get(endpoint)
        self.assertEqual(listed.status_code, 200, listed.content)
        self.assertIn(str(source), listed.content.decode())
        rows = [
            {
                "level": int(index < 10), "levelTitle": "Introducción" if index < 10 else "",
                "type": "TRUE_FALSE", "prompt": f"Reactivo {index}",
                "options": [], "answer": True, "correctFeedback": "Bien",
                "incorrectFeedback": "Repasa la explicación",
                "sourcePublicId": str(source), "difficulty": "BASIC",
            }
            for index in range(40)
        ]
        rows[0].update(type="MULTIPLE_CHOICE", options=["A", "B"], answer=1)
        rows[1].update(type="FILL_BLANK", options="La respuesta es __", answer=["texto"])
        rows[2].update(type="MATCHING", options={"left": ["A", "B"], "right": ["X", "Y"]},
                       answer=[2, 1])

        def publish(content, key, kind="JSON"):
            return client.post(
                endpoint, {"coursePublicId": str(course), "format": kind, "content": content},
                format="json", HTTP_X_CSRFTOKEN=csrf, HTTP_IDEMPOTENCY_KEY=str(key),
            )

        def no_publication():
            with connection.cursor() as cursor:
                cursor.execute("SELECT count(*) FROM course_version WHERE status='PUBLISHED'")
                self.assertEqual(cursor.fetchone()[0], 0)

        uri = os.environ["LEGALCODE_TEST_MONGO_URI"]
        database = os.getenv("LEGALCODE_CONTENT_MONGO_DATABASE", f"test_content_{uuid4().hex}")
        if not database.startswith("test_content_"):
            raise RuntimeError("Usa una base MongoDB desechable llamada test_content_*.")
        mongo = MongoClient(uri, uuidRepresentation="standard")
        self.addCleanup(mongo.close)
        self.addCleanup(mongo.drop_database, database)
        with (
            override_settings(MONGO_URI=uri, MONGO_DATABASE=database),
            patch("legalcode.core.documents._client", return_value=mongo),
        ):
            malformed = [*rows[:39], {**rows[39], "sourcePublicId": str(uuid4())}]
            invalid = publish(json.dumps(malformed), uuid4())
            self.assertEqual(invalid.status_code, 400, invalid.content)
            self.assertEqual(invalid.json()["errors"], [{
                "line": "40", "field": "sourcePublicId",
                "message": "Selecciona una fuente publicada del curso.",
            }])
            self.assertEqual(mongo[database].course_publications.count_documents({}), 0)
            no_publication()

            header = list(rows[0])
            output = io.StringIO()
            writer = csv.DictWriter(output, fieldnames=header)
            writer.writeheader()
            writer.writerows({
                **row, "options": json.dumps(row["options"]), "answer": json.dumps(row["answer"]),
            } for row in rows)
            file_content = output.getvalue()
            key = uuid4()

            def interrupted(collection, documents):
                if collection.name == "level_manifests":
                    raise PyMongoError("Fallo de prueba después del manifiesto")
                _insert_or_verify(collection, documents)

            with patch("legalcode.core.content_admin._insert_or_verify", side_effect=interrupted):
                response = publish(file_content, key, "CSV")
                self.assertEqual(response.status_code, 503, response.content)
            no_publication()
            self.assertEqual(mongo[database].course_publications.count_documents({}), 1)

            response = publish(file_content, key, "CSV")
            self.assertEqual(response.status_code, 201, response.content)
            self.assertEqual(response.json()["items"], 40)
            self.assertEqual(publish(file_content, key, "CSV").json(), response.json())
            self.assertEqual(publish(json.dumps(rows), key).status_code, 409)
            self.assertEqual(mongo[database].exercise_versions.count_documents({}), 40)
            self.assertEqual(mongo[database].level_manifests.count_documents({}), 1)
            detail = client.get(f"/api/v1/courses/{course}/")
            self.assertEqual(detail.status_code, 200, detail.content)
            node = detail.json()["levels"][0]["publicId"]
            attempt = client.post(
                "/api/v1/learning/attempts/",
                {"coursePublicId": str(course), "nodePublicId": node},
                format="json", HTTP_X_CSRFTOKEN=csrf, HTTP_IDEMPOTENCY_KEY=str(uuid4()),
            )
            self.assertEqual(attempt.status_code, 200, attempt.content)
            self.assertNotIn("answer_spec", attempt.content.decode())

            next_release = publish(json.dumps(rows), uuid4())
            self.assertEqual(next_release.status_code, 201, next_release.content)
            self.assertEqual(next_release.json()["version"], 2)
            self.assertEqual(publish(file_content, key, "CSV").json(), response.json())
            self.assertEqual(mongo[database].exercise_versions.count_documents({}), 80)
