import os
import threading
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor

RUN_DB_INTEGRATION = os.getenv("LEGALCODE_RUN_DB_INTEGRATION") == "1"


@unittest.skipUnless(
    RUN_DB_INTEGRATION,
    "define LEGALCODE_RUN_DB_INTEGRATION=1 y usa una base desechable con el DDL 001-004",
)
class RegistrationFlowIntegrationTests(unittest.TestCase):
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
        cls.terms_uuid = uuid.UUID("10000000-0000-4000-8000-000000000001")
        cls.notice_uuid = uuid.UUID("10000000-0000-4000-8000-000000000002")
        cls.required_purpose_uuid = uuid.UUID("10000000-0000-4000-8000-000000000003")
        cls.optional_purpose_uuid = uuid.UUID("10000000-0000-4000-8000-000000000004")

    def setUp(self):
        self._reset_business_data()
        with self.psycopg.connect(**self.database_options) as database:
            terms_id = database.execute(
                """
                INSERT INTO legal_document
                    (public_uuid, doc_type, version, url, sha256, effective_from)
                VALUES (%s, 'TERMS', 'itest', 'https://example.test/terms', %s, now())
                RETURNING id
                """,
                (self.terms_uuid, "a" * 64),
            ).fetchone()[0]
            del terms_id
            notice_id = database.execute(
                """
                INSERT INTO legal_document
                    (public_uuid, doc_type, version, url, sha256, effective_from)
                VALUES (%s, 'PRIVACY_NOTICE', 'itest', 'https://example.test/privacy', %s, now())
                RETURNING id
                """,
                (self.notice_uuid, "b" * 64),
            ).fetchone()[0]
            database.execute(
                """
                INSERT INTO processing_purpose
                    (public_uuid, legal_document_id, code, description, purpose_type)
                VALUES (%s, %s, 'ACCOUNT', 'Crear y administrar la cuenta', 'REQUIRED'),
                       (%s, %s, 'NEWS', 'Enviar novedades', 'OPTIONAL')
                """,
                (
                    self.required_purpose_uuid,
                    notice_id,
                    self.optional_purpose_uuid,
                    notice_id,
                ),
            )

    def tearDown(self):
        self._reset_business_data()

    def _reset_business_data(self):
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "TRUNCATE django_session, outbox_event, idempotency_record, "
                "legal_document, user_account CASCADE"
            )

    def _payload(self, email=None):
        return {
            "email": email or f"registration-{uuid.uuid4()}@example.test",
            "password": "correct-horse-battery-staple",
            "full_name": "Registro Integración",
            "declares_legal_age": True,
            "terms_document_uuid": str(self.terms_uuid),
            "purposes": [
                {"purpose_uuid": str(self.required_purpose_uuid), "granted": True},
                {"purpose_uuid": str(self.optional_purpose_uuid), "granted": False},
            ],
        }

    @staticmethod
    def _post_registration(payload, idempotency_key, barrier=None):
        from django.db import close_old_connections
        from rest_framework.test import APIClient

        close_old_connections()
        if barrier:
            barrier.wait(timeout=10)
        response = APIClient().post(
            "/api/v1/identity/registrations/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY=idempotency_key,
        )
        close_old_connections()
        return response.status_code, response.json(), response.headers

    def test_registration_options_returns_only_current_public_uuids(self):
        from rest_framework.test import APIClient

        response = APIClient().get("/api/v1/identity/registration-options/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["terms"]["document_uuid"], str(self.terms_uuid))
        self.assertNotIn("id", response.json()["terms"])
        self.assertEqual(len(response.json()["purposes"]), 2)

    def test_verification_is_idempotent_and_does_not_reenable_disabled_accounts(self):
        from rest_framework.test import APIClient

        from legalcode.identity.verification import issue_verification_token

        payload = self._payload()
        status, response, _ = self._post_registration(payload, f"registration-{uuid.uuid4()}")
        self.assertEqual(status, 201)
        account_uuid = response["account_uuid"]
        with self.psycopg.connect(**self.database_options) as database:
            event_uuid = database.execute(
                "SELECT event_uuid FROM outbox_event WHERE aggregate_uuid = %s", (account_uuid,)
            ).fetchone()[0]
        token = issue_verification_token(
            email=payload["email"], account_uuid=account_uuid, event_uuid=event_uuid
        )
        verify_url = "/api/v1/identity/email-verifications/"
        client = APIClient()
        tampered = client.post(verify_url, {"token": token + "x"}, format="json")
        self.assertEqual(tampered.status_code, 400)
        self.assertEqual(client.post(verify_url, {"token": token}, format="json").status_code, 204)
        with self.psycopg.connect(**self.database_options) as database:
            account = database.execute(
                "SELECT status, email_verified_at FROM user_account WHERE public_uuid = %s",
                (account_uuid,),
            ).fetchone()
            self.assertEqual(account[0], "ACTIVE")
            self.assertIsNotNone(account[1])
        self.assertEqual(client.post(verify_url, {"token": token}, format="json").status_code, 204)
        with self.psycopg.connect(**self.database_options) as database:
            verified_at = database.execute(
                "UPDATE user_account SET status = 'INACTIVE' WHERE public_uuid = %s "
                "RETURNING email_verified_at",
                (account_uuid,),
            ).fetchone()[0]
            self.assertEqual(verified_at, account[1])
        self.assertEqual(client.post(verify_url, {"token": token}, format="json").status_code, 400)

    def test_verification_rejects_expiry_and_a_changed_email(self):
        from rest_framework.test import APIClient

        from legalcode.identity.verification import issue_verification_token

        payload = self._payload()
        status, response, _ = self._post_registration(payload, f"registration-{uuid.uuid4()}")
        self.assertEqual(status, 201)
        account_uuid = response["account_uuid"]
        with self.psycopg.connect(**self.database_options) as database:
            event_uuid = database.execute(
                "SELECT event_uuid FROM outbox_event WHERE aggregate_uuid = %s", (account_uuid,)
            ).fetchone()[0]
            database.execute(
                "UPDATE user_account SET email = %s WHERE public_uuid = %s",
                ("changed@example.test", account_uuid),
            )
        token = issue_verification_token(
            email=payload["email"], account_uuid=account_uuid, event_uuid=event_uuid
        )
        verify_url = "/api/v1/identity/email-verifications/"
        client = APIClient()
        self.assertEqual(client.post(verify_url, {"token": token}, format="json").status_code, 400)
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "UPDATE user_account SET email = %s WHERE public_uuid = %s",
                (payload["email"], account_uuid),
            )
            database.execute(
                "UPDATE outbox_event SET created_at = now() - interval '25 hours' "
                "WHERE event_uuid = %s",
                (event_uuid,),
            )
        self.assertEqual(client.post(verify_url, {"token": token}, format="json").status_code, 400)

    def test_session_csrf_lockout_replays_expiry_and_logout(self):
        from rest_framework.test import APIClient

        payload = self._payload()
        status, response, _ = self._post_registration(payload, f"registration-{uuid.uuid4()}")
        self.assertEqual(status, 201)
        account_uuid = response["account_uuid"]
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("UPDATE user_account SET status = 'ACTIVE' WHERE public_uuid = %s",
                             (account_uuid,))

        client = APIClient(enforce_csrf_checks=True)
        url = "/api/v1/identity/session/"
        self.assertEqual(client.get(url).status_code, 204)
        credentials = {key: payload[key] for key in ("email", "password")}
        self.assertEqual(client.post(url, credentials, format="json").status_code, 403)

        def login(password, key=None):
            return client.post(
                url, {**credentials, "password": password}, format="json",
                HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
                HTTP_IDEMPOTENCY_KEY=key or f"login-{uuid.uuid4()}",
            )

        bad_key = f"login-{uuid.uuid4()}"
        self.assertEqual(login("incorrect", bad_key).status_code, 401)
        self.assertEqual(login("incorrect", bad_key).status_code, 401)
        for _ in range(4):
            self.assertEqual(login("incorrect").status_code, 401)
        self.assertEqual(login(payload["password"]).status_code, 401)
        with self.psycopg.connect(**self.database_options) as database:
            self.assertEqual(database.execute(
                "SELECT failed_login_count FROM user_account WHERE public_uuid = %s",
                (account_uuid,),
            ).fetchone()[0], 5)
            database.execute(
                "UPDATE user_account SET locked_until = now() - interval '1 minute' "
                "WHERE public_uuid = %s", (account_uuid,),
            )
        success_key = f"login-{uuid.uuid4()}"
        opened = login(payload["password"], success_key)
        self.assertEqual(opened.status_code, 200, opened.content)
        self.assertEqual(opened.json()["user"]["publicId"], account_uuid)
        self.assertEqual(login(payload["password"], success_key).json(), opened.json())
        self.assertEqual(client.get(url).json(), opened.json())
        privacy_url = "/api/v1/privacy/requests/"
        privacy_headers = {
            "HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value,
            "HTTP_IDEMPOTENCY_KEY": str(uuid.uuid4()),
        }
        privacy_payload = {"kind": "ACCESS", "detail": "Solicitud de prueba"}
        privacy = client.post(privacy_url, privacy_payload, format="json", **privacy_headers)
        self.assertEqual(privacy.status_code, 201, privacy.content)
        self.assertEqual(privacy.json()["status"], "RECEIVED")
        self.assertRegex(privacy.json()["folio"], r"^ARCO-\d{4}-\d{10}$")
        repeated = client.post(privacy_url, privacy_payload, format="json", **privacy_headers)
        self.assertEqual(repeated.json(), privacy.json())
        changed = client.post(privacy_url, {**privacy_payload, "kind": "CANCEL"},
                              format="json", **privacy_headers)
        self.assertEqual(changed.status_code, 409)
        self.assertEqual(client.get(privacy_url).json(), [privacy.json()])
        self.assertEqual(APIClient().get(privacy_url).status_code, 403)
        self.assertEqual(APIClient().get("/api/v1/courses/").status_code, 403)
        self.assertEqual(client.get("/api/v1/courses/").json(), [])
        self.assertEqual(client.get(f"/api/v1/courses/{uuid.uuid4()}/").status_code, 404)
        admin_url = "/api/v1/admin/accounts/"
        self.assertEqual(client.get(admin_url).status_code, 403)
        _, target, _ = self._post_registration(self._payload(), f"registration-{uuid.uuid4()}")
        target_uuid = target["account_uuid"]
        with self.psycopg.connect(**self.database_options) as database:
            database.execute(
                "UPDATE user_account SET status='ACTIVE' WHERE public_uuid=%s", (target_uuid,),
            )
            database.execute("""
                INSERT INTO user_role (user_id, role_id)
                SELECT user_account.id, role.id FROM user_account CROSS JOIN role
                WHERE public_uuid=%s AND role.code='ADMIN'
            """, (account_uuid,))
        accounts = client.get(admin_url)
        self.assertEqual(accounts.status_code, 200, accounts.content)
        self.assertNotIn("id", accounts.json()[0])
        deactivate = f"{admin_url}{target_uuid}/deactivate/"
        self.assertEqual(client.post(deactivate, HTTP_IDEMPOTENCY_KEY=target_uuid).status_code, 403)
        for _ in range(2):
            disabled = client.post(deactivate, HTTP_IDEMPOTENCY_KEY=target_uuid,
                                   HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
            self.assertEqual(disabled.status_code, 204, disabled.content)
        denied = client.post(f"{admin_url}{account_uuid}/deactivate/",
                             HTTP_IDEMPOTENCY_KEY=account_uuid,
                             HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        self.assertEqual(denied.status_code, 403)
        with self.psycopg.connect(**self.database_options) as database:
            self.assertEqual(database.execute(
                "SELECT count(*) FROM admin_audit_log "
                "WHERE entity_uuid=%s AND action='DEACTIVATE_ACCOUNT'",
                (target_uuid,),
            ).fetchone()[0], 1)
        self.assertEqual(client.delete(url).status_code, 403)
        for _ in range(2):
            self.assertEqual(client.delete(url, HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
                             .status_code, 204)
        self.assertEqual(client.get(url).status_code, 204)

    def test_google_requires_bound_state_and_consent_and_uses_subject_for_login(self):
        from unittest.mock import patch
        from urllib.parse import parse_qs, urlsplit

        from django.test import override_settings
        from rest_framework.test import APIClient

        base = "/api/v1/identity/google/"
        callback = f"{base}callback/"
        register = f"{base}registration/"
        client = APIClient(enforce_csrf_checks=True)
        with override_settings(
            GOOGLE_CLIENT_ID="synthetic-client",
            GOOGLE_CLIENT_SECRET="synthetic-secret",
            GOOGLE_REDIRECT_URI=f"http://testserver{callback}",
        ):
            def claims(subject, email):
                params = parse_qs(urlsplit(client.get(base)["Location"]).query)
                self.assertEqual(params["code_challenge_method"], ["S256"])
                return params["state"][0], {
                    "sub": subject, "nonce": params["nonce"][0],
                    "email": email, "email_verified": True, "name": "Prueba Google",
                }

            email = "google-synthetic@gmail.com"
            state, profile = claims("new-subject", email)
            verifier = "legalcode.identity.google._verified_claims"
            with patch(verifier, return_value=profile) as verify:
                self.assertIn("google=error", client.get(callback, {"state": "wrong", "code": "x"})[
                    "Location"
                ])
                verify.assert_not_called()
            state, profile = claims("new-subject", email)
            with patch(verifier, return_value={**profile, "nonce": "wrong"}):
                rejected = client.get(callback, {"state": state, "code": "x"})
                self.assertIn("google=error", rejected["Location"])
            state, profile = claims("new-subject", email)
            with patch("legalcode.identity.google._verified_claims", return_value=profile):
                self.assertTrue(client.get(callback, {"state": state, "code": "x"})[
                    "Location"
                ].endswith("#/registro-google"))
            payload = self._payload("ignored@example.test")
            self.assertEqual(client.get(register).json()["email"], email)
            self.assertEqual(client.post(register, payload, format="json").status_code, 403)
            header = {
                "HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value,
                "HTTP_IDEMPOTENCY_KEY": str(uuid.uuid4()),
            }
            self.assertEqual(client.post(register, {**payload, "purposes": []},
                                         format="json", **header).status_code, 400)
            result = client.post(register, payload, format="json", **header)
            self.assertEqual(result.status_code, 201, result.content)
            self.assertEqual(result.json()["user"]["email"], email)
            account_uuid = result.json()["user"]["publicId"]
            with self.psycopg.connect(**self.database_options) as database:
                self.assertEqual(database.execute(
                    "SELECT provider, provider_subject FROM auth_identity"
                ).fetchall(), [("GOOGLE", "new-subject")])
                outbox_count = database.execute("SELECT count(*) FROM outbox_event").fetchone()[0]
                self.assertEqual(outbox_count, 0)
            client = APIClient(enforce_csrf_checks=True)
            state, profile = claims("different-subject", email)
            with patch("legalcode.identity.google._verified_claims", return_value=profile):
                self.assertTrue(client.get(callback, {"state": state, "code": "x"})[
                    "Location"
                ].endswith("#/registro-google"))
                self.assertEqual(client.get("/api/v1/identity/session/").status_code, 204)
                client.get(register)
                duplicate = client.post(
                    register, payload, format="json",
                    HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
                    HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
                )
                self.assertEqual(duplicate.status_code, 409)
            state, profile = claims("new-subject", email)
            with patch("legalcode.identity.google._verified_claims", return_value=profile):
                self.assertTrue(client.get(callback, {"state": state, "code": "x"})[
                    "Location"
                ].endswith("#/inicio"))
            session = client.get("/api/v1/identity/session/")
            self.assertEqual(session.json()["user"]["publicId"], account_uuid)

    def test_google_registration_reports_stale_options_and_keeps_authorization(self):
        from unittest.mock import patch
        from urllib.parse import parse_qs, urlsplit

        from django.test import override_settings
        from rest_framework.test import APIClient

        base = "/api/v1/identity/google/"
        callback = f"{base}callback/"
        register = f"{base}registration/"
        email = "google-stale-options@gmail.com"
        client = APIClient(enforce_csrf_checks=True)

        def accounts():
            with self.psycopg.connect(**self.database_options) as database:
                return database.execute(
                    "SELECT count(*) FROM user_account WHERE email = %s", (email,)
                ).fetchone()[0]

        def publish(doc_type, current_uuid, version):
            """Cierra la versión vigente y publica otra en el mismo instante."""
            new_uuid = uuid.uuid4()
            with self.psycopg.connect(**self.database_options) as database:
                switch = database.execute("SELECT statement_timestamp()").fetchone()[0]
                database.execute(
                    "UPDATE legal_document SET effective_to = %s WHERE public_uuid = %s",
                    (switch, current_uuid),
                )
                document_id = database.execute(
                    """
                    INSERT INTO legal_document
                        (public_uuid, doc_type, version, url, sha256, effective_from)
                    VALUES (%s, %s, %s, 'https://example.test/new', %s, %s) RETURNING id
                    """,
                    (new_uuid, doc_type, version, "c" * 64, switch),
                ).fetchone()[0]
            return new_uuid, document_id

        with override_settings(
            GOOGLE_CLIENT_ID="synthetic-client",
            GOOGLE_CLIENT_SECRET="synthetic-secret",
            GOOGLE_REDIRECT_URI=f"http://testserver{callback}",
        ):
            params = parse_qs(urlsplit(client.get(base)["Location"]).query)
            profile = {
                "sub": "stale-options-subject", "nonce": params["nonce"][0],
                "email": email, "email_verified": True, "name": "Prueba Google",
            }
            with patch("legalcode.identity.google._verified_claims", return_value=profile):
                self.assertTrue(client.get(
                    callback, {"state": params["state"][0], "code": "x"}
                )["Location"].endswith("#/registro-google"))
            self.assertEqual(client.get(register).status_code, 200)

            def post(payload):
                return client.post(
                    register, payload, format="json",
                    HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
                    HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
                )

            loaded = self._payload("ignored@example.test")  # Opciones que cargó el formulario.

            new_terms, _ = publish("TERMS", self.terms_uuid, "itest-2")
            rejected = post(loaded)
            self.assertEqual(rejected.status_code, 422, rejected.content)
            self.assertEqual(rejected.json()["code"], "TERMS_NOT_CURRENT")
            self.assertEqual(accounts(), 0)
            self.assertEqual(client.get(register).json()["email"], email)  # Google sigue vigente.

            _, notice_id = publish("PRIVACY_NOTICE", self.notice_uuid, "itest-2")
            required, optional = uuid.uuid4(), uuid.uuid4()
            with self.psycopg.connect(**self.database_options) as database:
                database.execute(
                    """
                    INSERT INTO processing_purpose
                        (public_uuid, legal_document_id, code, description, purpose_type)
                    VALUES (%s, %s, 'ACCOUNT', 'Crear y administrar la cuenta (2)', 'REQUIRED'),
                           (%s, %s, 'NEWS', 'Enviar novedades', 'OPTIONAL')
                    """,
                    (required, notice_id, optional, notice_id),
                )
            rejected = post({**loaded, "terms_document_uuid": str(new_terms)})
            self.assertEqual(rejected.status_code, 422, rejected.content)
            self.assertEqual(rejected.json()["code"], "PURPOSE_NOT_CURRENT")
            self.assertEqual(accounts(), 0)
            self.assertEqual(client.get(register).status_code, 200)

            # Reenvío manual con las opciones vigentes, sin reiniciar Google.
            created = post({
                **loaded,
                "terms_document_uuid": str(new_terms),
                "purposes": [
                    {"purpose_uuid": str(required), "granted": True},
                    {"purpose_uuid": str(optional), "granted": False},
                ],
            })
            self.assertEqual(created.status_code, 201, created.content)
            self.assertEqual(created.json()["user"]["email"], email)
            self.assertEqual(accounts(), 1)

    def test_catalog_returns_public_route_and_omits_drafts(self):
        from bson import ObjectId
        from django.test import override_settings
        from pymongo import MongoClient
        from rest_framework.test import APIClient

        from legalcode.accounts.models import UserAccount
        from legalcode.core.documents import document_checksum
        from legalcode.identity.sessions import establish_session

        payload = self._payload()
        status, response, _ = self._post_registration(payload, f"registration-{uuid.uuid4()}")
        self.assertEqual(status, 201)
        account_uuid = response["account_uuid"]
        course_uuid, version_uuid, level_uuid, publication_uuid = [uuid.uuid4() for _ in range(4)]
        glossary = {
            "_id": ObjectId(), "entry_uuid": uuid.uuid4(), "revision_uuid": uuid.uuid4(),
            "course_uuid": course_uuid, "status": "PUBLISHED", "term": "Término ficticio",
            "definition": "Definición de prueba.",
        }
        glossary["checksum"] = document_checksum(glossary)
        publication = {
            "_id": ObjectId(), "revision_uuid": publication_uuid, "course_uuid": course_uuid,
            "course_version": 1, "status": "PUBLISHED",
            "glossary_revision_uuids": [glossary["revision_uuid"]],
        }
        publication["checksum"] = document_checksum(publication)
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("UPDATE user_account SET status='ACTIVE' WHERE public_uuid=%s",
                             (account_uuid,))
            database.execute("""
                INSERT INTO legal_code VALUES ('LFDA','Ley de prueba','LAW','coral',
                    'https://example.test') ON CONFLICT DO NOTHING
            """)
            course = database.execute("""
                INSERT INTO course(public_uuid,code,title,description)
                VALUES (%s,'LFDA','Curso ficticio','Datos de prueba') RETURNING id
            """, (course_uuid,)).fetchone()[0]
            version = database.execute("""
                INSERT INTO course_version(public_uuid,course_id,version_no)
                VALUES (%s,%s,1) RETURNING id
            """, (version_uuid, course)).fetchone()[0]
            level = database.execute("""
                INSERT INTO level(public_uuid,course_version_id,position,title)
                VALUES (%s,%s,1,'Nivel ficticio') RETURNING id
            """, (level_uuid, version)).fetchone()[0]
            source = database.execute("""
                INSERT INTO legal_source(public_uuid,revision,legal_code,article,didactic_summary,
                    official_url,retrieved_at,checksum,effective_from,status)
                VALUES (gen_random_uuid(),1,'LFDA','TEST','Prueba','https://example.test',
                    current_date,repeat('a',64),current_date,'PUBLISHED') RETURNING id
            """).fetchone()[0]
            exercises = [{
                "_id": ObjectId(), "exercise_uuid": uuid.uuid4(), "revision_uuid": uuid.uuid4(),
                "course_uuid": course_uuid, "status": "PUBLISHED", "type": "TRUE_FALSE",
                "prompt": "Pregunta ficticia", "interaction": {}, "answer_spec": {"value": True},
                "feedback": {"correct": "Correcto.", "incorrect": "Revisa."},
            } for _ in range(40)]
            for position, exercise in enumerate(exercises, start=1):
                exercise["checksum"] = document_checksum(exercise)
                revision = exercise["revision_uuid"]
                database.execute("""
                INSERT INTO document_revision_registry(revision_uuid,entity_uuid,entity_type,
                    mongo_collection,mongo_document_id,revision_no,schema_version,checksum)
                VALUES (%s,%s,'EXERCISE','exercise_versions',%s,1,1,%s)
                """, (revision, exercise["exercise_uuid"], str(exercise["_id"]),
                      exercise["checksum"]))
                database.execute("INSERT INTO revision_legal_basis VALUES (%s,%s,true)",
                                 (revision, source))
                if position <= 10:
                    database.execute("INSERT INTO level_item_ref VALUES (%s,%s,%s)",
                                     (level, position, revision))
                database.execute("INSERT INTO mastery_pool_item VALUES (%s,%s,%s)",
                                 (version, revision, position <= 10))
            database.execute("""
                UPDATE document_revision_registry SET status='PUBLISHED'
                WHERE revision_uuid = ANY(%s)
            """, ([exercise["revision_uuid"] for exercise in exercises],))
            database.execute("""
                INSERT INTO document_revision_registry(revision_uuid,entity_uuid,entity_type,
                    mongo_collection,mongo_document_id,revision_no,schema_version,checksum,status)
                VALUES (%s,%s,'COURSE_PUBLICATION','course_publications',%s,1,1,%s,'PUBLISHED'),
                    (%s,%s,'GLOSSARY','glossary_entry_versions',%s,1,1,%s,'DRAFT')
            """, (publication_uuid, course_uuid, str(publication["_id"]), publication["checksum"],
                  glossary["revision_uuid"], glossary["entry_uuid"], str(glossary["_id"]),
                  glossary["checksum"]))
            database.execute("INSERT INTO revision_legal_basis VALUES (%s,%s,true)",
                             (glossary["revision_uuid"], source))
            database.execute("UPDATE document_revision_registry SET status='PUBLISHED' "
                             "WHERE revision_uuid=%s", (glossary["revision_uuid"],))
            database.execute("UPDATE level SET status='PUBLISHED' WHERE id=%s", (level,))
            database.execute("""
                UPDATE course_version SET publication_uuid=%s, checksum=%s,
                    status='PUBLISHED' WHERE id=%s
            """, (publication_uuid, publication["checksum"], version))
            database.execute("""
                INSERT INTO course_version(public_uuid,course_id,version_no)
                VALUES (gen_random_uuid(),%s,2)
            """, (course,))
        client = APIClient()
        session = client.session
        establish_session(session, UserAccount.objects.get(public_uuid=account_uuid))
        session.save()
        from django.conf import settings

        client.cookies[settings.SESSION_COOKIE_NAME] = session.session_key
        try:
            listed = client.get("/api/v1/courses/")
            self.assertEqual(listed.status_code, 200, listed.content)
            self.assertEqual(listed.json()[0]["publicId"], str(course_uuid))
            self.assertEqual(listed.json()[0]["activeVersion"]["versionNumber"], 1)
            detail = client.get(f"/api/v1/courses/{course_uuid}/")
            self.assertEqual(detail.status_code, 200)
            self.assertEqual(detail.json()["levels"][0]["publicId"], str(level_uuid))
            self.assertNotIn(b"answer_spec", detail.content)
            glossary_url = f"/api/v1/courses/{course_uuid}/glossary/"
            self.assertEqual(APIClient().get(glossary_url).status_code, 403)
            with override_settings(MONGO_URI=""):
                self.assertEqual(client.get(glossary_url).status_code, 503)
            test_mongo_uri = os.getenv("LEGALCODE_TEST_MONGO_URI")
            if test_mongo_uri:
                mongo_name = "legalcode_test_" + uuid.uuid4().hex
                with MongoClient(test_mongo_uri, uuidRepresentation="standard") as mongo_client:
                    try:
                        mongo = mongo_client[mongo_name]
                        mongo.course_publications.insert_one(publication)
                        mongo.glossary_entry_versions.insert_one(glossary)
                        mongo.exercise_versions.insert_many(exercises)
                        with override_settings(MONGO_URI=test_mongo_uri, MONGO_DATABASE=mongo_name):
                            published = client.get(glossary_url)
                            self.assertEqual(published.status_code, 200, published.content)
                            self.assertEqual(published.json(), [{
                                "publicId": str(glossary["entry_uuid"]),
                                "term": glossary["term"],
                                "definition": glossary["definition"],
                                "legalReference": "LFDA · art. TEST",
                            }])
                            mongo.glossary_entry_versions.update_one(
                                {"_id": glossary["_id"]}, {"$set": {"definition": "altered"}}
                            )
                            self.assertEqual(client.get(glossary_url).status_code, 503)
                            self._check_learning(client, course_uuid, level_uuid, version_uuid,
                                                 exercises[1]["revision_uuid"])
                            self._check_audit(client, mongo, source)
                    finally:
                        mongo_client.drop_database(mongo_name)
        finally:
            with self.psycopg.connect(**self.database_options) as database:
                database.execute(
                    "TRUNCATE course, document_revision_registry, legal_source CASCADE"
                )

    def _check_learning(self, client, course_uuid, level_uuid, version_uuid, future_question):
        from rest_framework.test import APIClient

        start_url = "/api/v1/learning/attempts/"

        def start(node, key=None):
            return client.post(
                start_url,
                {"coursePublicId": str(course_uuid), "nodePublicId": str(node)},
                HTTP_IDEMPOTENCY_KEY=str(key or uuid.uuid4()), format="json",
            )

        key = uuid.uuid4()
        self.assertEqual(start(version_uuid).status_code, 409)
        certificate_url = f"/api/v1/course-versions/{version_uuid}/certificate/"
        self.assertEqual(client.post(certificate_url, {}, HTTP_IDEMPOTENCY_KEY=str(version_uuid),
                                     format="json").status_code, 204)
        starting = start(level_uuid, key)
        self.assertEqual(starting.status_code, 200, starting.content)
        first = starting.json()
        self.assertEqual(start(level_uuid, key).json(), first)
        self.assertNotIn(b"answer_spec", starting.content)
        self.assertEqual(start(version_uuid, key).status_code, 409)
        answer_url = f"{start_url}{first['publicId']}/answers/"
        first_prompt = first["prompt"]
        wrong = {"questionPublicId": first_prompt["publicId"],
                 "optionPublicId": first_prompt["options"][1]["publicId"]}
        answer_key = str(uuid.uuid4())
        response = client.post(answer_url, wrong, HTTP_IDEMPOTENCY_KEY=answer_key, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        evaluation = response.json()
        self.assertEqual(evaluation["livesRemaining"], 2)
        self.assertIn("Verdadero", evaluation["feedback"])
        self.assertEqual(client.post(answer_url, wrong, HTTP_IDEMPOTENCY_KEY=answer_key,
                                     format="json").json(), evaluation)
        self.assertEqual(APIClient().post(answer_url, wrong, HTTP_IDEMPOTENCY_KEY=answer_key,
                                          format="json").status_code, 403)

        fresh = start(level_uuid).json()
        next_url = f"{start_url}{fresh['publicId']}/answers/"
        early = {"questionPublicId": str(future_question),
                 "optionPublicId": evaluation["nextPrompt"]["options"][0]["publicId"]}
        self.assertEqual(client.post(next_url, early, HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
                                     format="json").status_code, 409)

        def complete(attempt):
            prompt = attempt["prompt"]
            url = f"{start_url}{attempt['publicId']}/answers/"
            for _ in range(attempt["totalQuestions"]):
                answer = {"questionPublicId": prompt["publicId"],
                          "optionPublicId": prompt["options"][0]["publicId"]}
                request_key = str(uuid.uuid4())
                response = client.post(url, answer, HTTP_IDEMPOTENCY_KEY=request_key, format="json")
                self.assertEqual(response.status_code, 200, response.content)
                outcome = response.json()
                prompt = outcome["nextPrompt"]
            self.assertEqual(client.post(url, answer, HTTP_IDEMPOTENCY_KEY=request_key,
                                         format="json").json(), outcome)
            return outcome["result"]

        result = complete(fresh)
        self.assertEqual((result["status"], result["stars"]), ("PASSED", 5))
        self.assertEqual(client.get(f"/api/v1/courses/{course_uuid}/nodes/{level_uuid}/result/")
                         .json(), result)
        mastery = start(version_uuid).json()
        self.assertEqual(mastery["totalQuestions"], 20)
        self.assertEqual(complete(mastery)["status"], "PASSED")
        self._check_certificate(client, certificate_url, version_uuid)
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("""
                INSERT INTO achievement (code,name,description,criteria_type,criteria_value,
                                          icon_name,alt_text)
                VALUES ('PROFILE_TEST', 'Logro de prueba', 'Descripción',
                        'PERFECT_LEVEL', 1, 'star', 'Logro')
                ON CONFLICT (code) DO NOTHING
            """)
        profile_url = "/api/v1/profile/progress/"
        self.assertEqual(APIClient().get(profile_url).status_code, 403)
        profile = client.get(profile_url)
        self.assertEqual(profile.status_code, 200, profile.content)
        progress = profile.json()
        self.assertEqual(progress["levels"][0]["publicId"], str(level_uuid))
        self.assertEqual(progress["levels"][0]["stars"], 5)
        self.assertEqual(progress["masteries"][0]["publicId"], str(version_uuid))
        self.assertIn("PROFILE_TEST", [entry["code"] for entry in progress["achievements"]])
        self.assertEqual(start(level_uuid, key).json(), first)
        prompt = evaluation["nextPrompt"]
        for expected_lives in (1, 0):
            answer = {"questionPublicId": prompt["publicId"],
                      "optionPublicId": prompt["options"][1]["publicId"]}
            response = client.post(answer_url, answer, HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
                                   format="json")
            self.assertEqual(response.status_code, 200, response.content)
            outcome = response.json()
            self.assertEqual(outcome["livesRemaining"], expected_lives)
            prompt = outcome["nextPrompt"]
        self.assertEqual(outcome["result"]["status"], "FAILED")
        self.assertEqual(outcome["result"]["bestStars"], 5)

    def _check_certificate(self, client, issue_url, version_uuid):
        from tempfile import TemporaryDirectory

        from django.test import override_settings
        from rest_framework.test import APIClient

        with TemporaryDirectory() as folder, override_settings(STORAGES={
            "private": {"BACKEND": "django.core.files.storage.FileSystemStorage",
                        "OPTIONS": {"location": folder}},
        }):
            headers = {"HTTP_IDEMPOTENCY_KEY": str(version_uuid)}
            issued = client.post(issue_url, {}, format="json", **headers)
            self.assertEqual(issued.status_code, 200, issued.content)
            first = issued.json()
            repeated = client.post(issue_url, {}, format="json", **headers).json()
            self.assertEqual(first["publicId"], repeated["publicId"])
            self.assertEqual(first["folio"], repeated["folio"])
            download = first["downloadUrl"]
            self.assertEqual(client.get(download.split("?")[0]).status_code, 404)
            self.assertEqual(APIClient().get(download).status_code, 403)
            pdf = client.get(download)
            self.assertEqual(pdf.status_code, 200, pdf.content if not pdf.streaming else "")
            self.assertEqual(pdf["Content-Type"], "application/pdf")
            self.assertTrue(b"".join(pdf.streaming_content).startswith(b"%PDF"))
            public = APIClient().get(f"/api/v1/certificates/{first['publicId']}/verification/")
            self.assertEqual(public.json()["status"], "VALID")
            self.assertNotIn("holderName", public.json())
            self.assertNotIn("downloadUrl", public.json())

    def _check_audit(self, client, mongo, source):
        from datetime import UTC, datetime

        from bson import ObjectId
        from rest_framework.test import APIClient

        from legalcode.core.documents import document_checksum

        validator_db = os.getenv("LEGALCODE_TEST_VALIDATOR_DB")
        if validator_db:
            for name in ("audit_template_versions", "audit_run_snapshots"):
                options = mongo.client[validator_db][name].options()
                mongo.create_collection(name, validator=options["validator"])

        with self.psycopg.connect(**self.database_options) as database:
            source_uuid, source_revision = database.execute(
                "SELECT public_uuid, revision FROM legal_source WHERE id=%s", (source,)
            ).fetchone()
        basis = [{"source_uuid": source_uuid, "revision": source_revision, "is_primary": True}]
        options = [
            {"id": choice, "text": choice, "result_status": status, "observation": "Prueba",
             "recommendation": "Acción de prueba", "legal_basis": basis}
            for choice, status in (("yes", "COMPLIANT"), ("no", "NON_COMPLIANT"))
        ]
        moment = datetime(2025, 1, 1, tzinfo=UTC)
        template = {
            "_id": ObjectId(), "revision_uuid": uuid.uuid4(), "revision": 1, "schema_version": 1,
            "template_uuid": uuid.uuid4(), "version": 1, "status": "PUBLISHED",
            "created_at": moment, "published_at": moment,
            "effective_from": moment, "project_type": "WEB", "legal_basis": basis,
            "questions": [
                {"id": "initial", "position": 1, "text": "Pregunta uno", "options": options},
                {"id": "followup", "position": 2, "text": "Pregunta dos", "options": options,
                 "show_if": [{"question_id": "initial", "option_id": "yes"}]},
            ],
        }
        template["checksum"] = document_checksum(template)
        mongo.audit_template_versions.insert_one(template)
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("""
                INSERT INTO document_revision_registry(revision_uuid,entity_uuid,entity_type,
                    mongo_collection,mongo_document_id,revision_no,schema_version,checksum)
                VALUES (%s,%s,'AUDIT_TEMPLATE','audit_template_versions',%s,1,1,%s)
            """, (template["revision_uuid"], template["template_uuid"], str(template["_id"]),
                  template["checksum"]))
            database.execute("INSERT INTO revision_legal_basis VALUES (%s,%s,true)",
                             (template["revision_uuid"], source))
            database.execute("UPDATE document_revision_registry SET status='PUBLISHED' "
                             "WHERE revision_uuid=%s", (template["revision_uuid"],))
        visible = client.get("/api/v1/audit/templates/WEB/")
        self.assertEqual(visible.status_code, 200, visible.content)
        self.assertNotIn(b"result_status", visible.content)
        first, second = visible.json()["questions"]
        url = "/api/v1/audit/runs/"
        key = str(uuid.uuid4())
        data = {"projectName": "Proyecto ficticio", "projectType": "WEB",
                "templatePublicId": visible.json()["publicId"],
                "readme": "## Licencia\nMención ficticia https://example.test/audit",
                "answers": {first["publicId"]: first["options"][1]["publicId"]}}
        hidden = {**data, "answers": {**data["answers"],
                                      second["publicId"]: second["options"][0]["publicId"]}}
        self.assertEqual(client.post(url, hidden, HTTP_IDEMPOTENCY_KEY=key,
                                     format="json").status_code, 400)
        response = client.post(url, data, HTTP_IDEMPOTENCY_KEY=key, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        result = response.json()
        self.assertEqual((result["status"], result["score"]), ("NON_COMPLIANT", 0))
        self.assertEqual(result["readmeSignals"], ["LICENSE_SECTION", "HTTPS_LINK"])
        replay = client.post(url, data, HTTP_IDEMPOTENCY_KEY=key, format="json").json()
        self.assertEqual(replay["publicId"], result["publicId"])
        self.assertEqual(len(client.get(url).json()), 1)
        self.assertEqual(mongo.audit_run_snapshots.count_documents({}), 1)
        snapshot = mongo.audit_run_snapshots.find_one()
        self.assertNotIn("Mención ficticia", str(snapshot))
        self.assertRegex(snapshot["readme_evidence"]["sha256"], r"^[a-f0-9]{64}$")
        self.assertEqual(APIClient().get(result["downloadUrl"]).status_code, 403)
        report = client.get(result["downloadUrl"])
        self.assertEqual(report.status_code, 200)
        self.assertTrue(b"".join(report.streaming_content).startswith(b"%PDF"))

    def test_same_key_concurrently_creates_one_account_and_one_event(self):
        payload = self._payload()
        idempotency_key = f"registration-{uuid.uuid4()}"
        barrier = threading.Barrier(2)

        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(self._post_registration, payload, idempotency_key, barrier)
                for _ in range(2)
            ]
            results = [future.result(timeout=30) for future in futures]

        self.assertEqual([result[0] for result in results], [201, 201])
        account_uuids = {result[1]["account_uuid"] for result in results}
        self.assertEqual(len(account_uuids), 1)
        self.assertEqual(
            sum(result[2].get("Idempotency-Replayed") == "true" for result in results),
            1,
        )

        account_uuid = account_uuids.pop()
        from legalcode.accounts.models import UserAccount

        account = UserAccount.objects.get(public_uuid=account_uuid)
        self.assertTrue(account.check_password(payload["password"]))
        self.assertFalse(UserAccount._meta.managed)
        self.assertEqual(UserAccount._meta.db_table, "user_account")
        with self.psycopg.connect(**self.database_options) as database:
            account_id = database.execute(
                "SELECT id FROM user_account WHERE public_uuid = %s", (account_uuid,)
            ).fetchone()[0]
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM user_account WHERE public_uuid = %s", (account_uuid,)
                ).fetchone()[0],
                1,
            )
            for table in ("auth_identity", "user_role", "document_acceptance", "consent"):
                self.assertEqual(
                    database.execute(
                        f"SELECT count(*) FROM {table} WHERE user_id = %s",  # noqa: S608
                        (account_id,),
                    ).fetchone()[0],
                    1,
                )
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM outbox_event WHERE aggregate_uuid = %s",
                    (account_uuid,),
                ).fetchone()[0],
                1,
            )
            self.assertEqual(
                database.execute(
                    "SELECT count(*) FROM idempotency_record WHERE scope = 'identity.registration'"
                ).fetchone()[0],
                1,
            )

    def test_worker_uses_event_uuid_as_provider_idempotency_key(self):
        from legalcode.outbox.worker import process_one

        class RecordingProvider:
            def __init__(self):
                self.calls = []

            def send_email_verification(self, **message):
                self.calls.append(message)

        response_status, response_body, _ = self._post_registration(
            self._payload(), f"registration-{uuid.uuid4()}"
        )
        self.assertEqual(response_status, 201)
        provider = RecordingProvider()

        self.assertEqual(process_one(provider), "sent")
        self.assertEqual(process_one(provider), "idle")
        self.assertEqual(len(provider.calls), 1)
        call = provider.calls[0]
        self.assertEqual(call["idempotency_key"], str(call["event_uuid"]))
        self.assertEqual(str(call["account_uuid"]), response_body["account_uuid"])
        with self.psycopg.connect(**self.database_options) as database:
            status = database.execute(
                "SELECT status FROM outbox_event WHERE event_uuid = %s", (call["event_uuid"],)
            ).fetchone()[0]
        self.assertEqual(status, "SENT")

    def test_same_key_rejects_a_different_request_without_new_writes(self):
        idempotency_key = f"registration-{uuid.uuid4()}"
        first_payload = self._payload()
        first_status, first_body, _ = self._post_registration(
            first_payload, idempotency_key
        )
        changed_payload = {**first_payload, "full_name": "Solicitud diferente"}

        second_status, second_body, _ = self._post_registration(
            changed_payload, idempotency_key
        )

        self.assertEqual(first_status, 201)
        self.assertEqual(second_status, 409)
        self.assertEqual(second_body["code"], "IDEMPOTENCY_KEY_REUSED")
        with self.psycopg.connect(**self.database_options) as database:
            self.assertEqual(database.execute("SELECT count(*) FROM user_account").fetchone()[0], 1)
            self.assertEqual(database.execute("SELECT count(*) FROM outbox_event").fetchone()[0], 1)
            self.assertEqual(
                str(
                    database.execute(
                        "SELECT resource_public_uuid FROM idempotency_record"
                    ).fetchone()[0]
                ),
                first_body["account_uuid"],
            )

    def test_lex_dialog_enforces_session_context_and_publication(self):
        from django.conf import settings
        from rest_framework.test import APIClient

        from legalcode.accounts.models import UserAccount
        from legalcode.identity.sessions import establish_session

        client = APIClient()
        url = "/api/v1/lex/dialog/"
        self.assertEqual(client.get(url).status_code, 403)
        status, response, _ = self._post_registration(
            self._payload(), f"registration-{uuid.uuid4()}"
        )
        self.assertEqual(status, 201)
        account_uuid = response["account_uuid"]
        UserAccount.objects.filter(public_uuid=account_uuid).update(status="ACTIVE")
        account = UserAccount.objects.get(public_uuid=account_uuid)
        session = client.session
        establish_session(session, account)
        session.save()
        client.cookies[settings.SESSION_COOKIE_NAME] = session.session_key

        draft_uuid = uuid.uuid4()
        with self.psycopg.connect(**self.database_options) as database:
            expression_id = database.execute(
                "SELECT id FROM lex_expression WHERE code='THINKING'"
            ).fetchone()[0]
            root_id, target_id = [row[0] for row in database.execute(
                """
                INSERT INTO lex_dialog_node
                    (node_key, context, message, expression_id, is_root, status)
                VALUES ('test.root','LEVEL','Raíz',%s,true,'PUBLISHED'),
                       ('test.tip','LEVEL','Sugerencia',%s,false,'PUBLISHED')
                RETURNING id
                """,
                (expression_id, expression_id),
            ).fetchall()]
            draft_id = database.execute(
                """
                INSERT INTO lex_dialog_node
                    (public_uuid, node_key, context, message, expression_id, status)
                VALUES (%s,'test.draft','LEVEL','Texto reservado',%s,'DRAFT')
                RETURNING id
                """,
                (draft_uuid, expression_id),
            ).fetchone()[0]
            database.execute(
                """
                INSERT INTO lex_dialog_option (node_id, position, label, target_node_id)
                VALUES (%s,1,'Ver sugerencia',%s), (%s,2,'Borrador',%s)
                """,
                (root_id, target_id, root_id, draft_id),
            )

        root = client.get(url, {"context": "LEVEL"})
        self.assertEqual(root.status_code, 200, root.content)
        self.assertNotIn("id", root.json())
        self.assertEqual(len(root.json()["options"]), 1)
        target = root.json()["options"][0]["targetNodePublicId"]
        self.assertEqual(str(uuid.UUID(target)), target)
        branch = client.get(url, {"context": "LEVEL", "node": target})
        self.assertEqual(branch.status_code, 200, branch.content)
        self.assertEqual(branch.json()["publicId"], target)
        self.assertEqual(branch.json()["options"], [])
        self.assertEqual(client.get(url, {"context": "GLOBAL", "node": target}).status_code, 404)
        self.assertEqual(client.get(url, {"context": "LEVEL", "node": "1"}).status_code, 400)
        self.assertEqual(
            client.get(url, {"context": "LEVEL", "node": str(draft_uuid)}).status_code,
            404,
        )

    def test_privacy_staff_transitions_and_owner_export(self):
        from rest_framework.test import APIClient

        account = self._payload()
        account["purposes"][1]["granted"] = True
        staff = self._payload()
        for payload in (account, staff):
            status, _, _ = self._post_registration(payload, f"registration-{uuid.uuid4()}")
            self.assertEqual(status, 201)
        with self.psycopg.connect(**self.database_options) as database:
            database.execute("UPDATE user_account SET status='ACTIVE'")
            database.execute("""
                INSERT INTO user_role(user_id,role_id)
                SELECT u.id,r.id FROM user_account u CROSS JOIN role r
                WHERE u.email=%s AND r.code='ADMIN'
            """, (staff["email"],))

        def signed_in(payload):
            client = APIClient(enforce_csrf_checks=True)
            url = "/api/v1/identity/session/"
            self.assertEqual(client.get(url).status_code, 204)
            opened = client.post(
                url, {key: payload[key] for key in ("email", "password")}, format="json",
                HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
                HTTP_IDEMPOTENCY_KEY=f"login-{uuid.uuid4()}",
            )
            self.assertEqual(opened.status_code, 200, opened.content)
            return client

        owner, admin = signed_in(account), signed_in(staff)
        mine = "/api/v1/privacy/requests/"
        queue = "/api/v1/admin/privacy/requests/"

        def post(client, url, payload, key=None):
            return client.post(
                url, payload, format="json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
                HTTP_IDEMPOTENCY_KEY=key or str(uuid.uuid4()),
            )

        requests = {}
        for kind in ("ACCESS", "RECTIFY", "REVOKE_CONSENT", "OPPOSE", "CANCEL"):
            response = post(owner, mine, {"kind": kind, "detail": "Solicitud de prueba"})
            self.assertEqual(response.status_code, 201, response.content)
            requests[kind] = response.json()["publicId"]
        own_staff = post(admin, mine, {"kind": "ACCESS", "detail": "Solicitud propia"}).json()
        self.assertEqual(owner.get(queue).status_code, 403)
        own_review = post(admin, f'{queue}{own_staff["publicId"]}/', {"action": "VERIFY"})
        self.assertEqual(own_review.status_code, 403)
        queued = admin.get(queue)
        self.assertEqual(queued.status_code, 200, queued.content)
        revoke = next(row for row in queued.json() if row["kind"] == "REVOKE_CONSENT")
        self.assertEqual([item["publicId"] for item in revoke["purposes"]],
                         [str(self.optional_purpose_uuid)])

        admin_access = f"{queue}{requests['ACCESS']}/"
        export_url = f"{mine}{requests['ACCESS']}/export/"
        self.assertEqual(owner.get(export_url).status_code, 404)
        response = post(owner, admin_access, {"action": "VERIFY"})
        self.assertEqual(response.status_code, 403)
        denied_csrf = admin.post(
            admin_access, {"action": "VERIFY"}, format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
        )
        self.assertEqual(denied_csrf.status_code, 403)
        denied_order = post(admin, admin_access, {"action": "RESPOND", "resolution": "Lista"})
        self.assertEqual(denied_order.status_code, 409)

        for kind, identifier in requests.items():
            endpoint = f"{queue}{identifier}/"
            key = str(uuid.uuid4())
            for _ in range(2):
                verified = post(admin, endpoint, {"action": "VERIFY"}, key)
                self.assertEqual(verified.status_code, 204, verified.content)
            reused = post(admin, endpoint, {"action": "EXTEND", "resolution": "Ampliación"}, key)
            self.assertEqual(reused.status_code, 409)
            if kind == "ACCESS":
                action = {"action": "EXTEND", "resolution": "Ampliación justificada"}
                self.assertEqual(post(admin, endpoint, action).status_code, 204)
                self.assertEqual(post(admin, endpoint, action).status_code, 409)
            if kind == "OPPOSE":
                rejected = post(admin, endpoint, {"action": "REJECT", "resolution": "Motivo"})
                self.assertEqual(rejected.status_code, 204)
                continue
            responded = post(admin, endpoint, {"action": "RESPOND", "resolution": "Decisión"})
            self.assertEqual(responded.status_code, 204, responded.content)
            action = {"action": "COMPLETE", "resolution": "Solicitud atendida"}
            if kind == "RECTIFY":
                action["fullName"] = "Nombre Rectificado"
            if kind == "REVOKE_CONSENT":
                forbidden = post(admin, endpoint, {
                    **action, "purposeId": str(self.required_purpose_uuid),
                })
                self.assertEqual(forbidden.status_code, 409)
                action["purposeId"] = str(self.optional_purpose_uuid)
            completed = post(admin, endpoint, action)
            self.assertEqual(completed.status_code, 409 if kind == "CANCEL" else 204,
                             completed.content)

        exported = owner.get(export_url)
        self.assertEqual(exported.status_code, 200, exported.content)
        self.assertEqual(exported["Cache-Control"], "no-store")
        self.assertTrue(exported["Content-Disposition"].startswith("attachment"))
        profile = exported.json()["profile"]
        self.assertEqual(profile["full_name"], "Nombre Rectificado")
        self.assertNotIn("password_hash", profile)
        self.assertNotIn(staff["email"], exported.content.decode())
        consents = {item["code"]: item["revoked_at"] for item in exported.json()["consents"]}
        self.assertIsNotNone(consents["NEWS"])
        self.assertIsNone(consents["ACCOUNT"])
        self.assertEqual(admin.get(export_url).status_code, 404)
        with self.psycopg.connect(**self.database_options) as database:
            count = database.execute(
                "SELECT count(*) FROM admin_audit_log WHERE action='PRIVACY_VERIFY'"
            ).fetchone()[0]
        self.assertEqual(count, 5)

    def test_worker_records_provider_failure_through_finish_function(self):
        from legalcode.outbox.providers import EmailProviderError
        from legalcode.outbox.worker import process_one

        class FailingProvider:
            def send_email_verification(self, **message):
                raise EmailProviderError("simulated")

        response_status, _, _ = self._post_registration(
            self._payload(), f"registration-{uuid.uuid4()}"
        )
        self.assertEqual(response_status, 201)

        self.assertEqual(process_one(FailingProvider()), "retry")
        with self.psycopg.connect(**self.database_options) as database:
            status, attempts, error_code = database.execute(
                "SELECT status, attempt_count, last_error FROM outbox_event"
            ).fetchone()
        self.assertEqual((status, attempts, error_code), ("PENDING", 1, "PROVIDER_UNAVAILABLE"))
