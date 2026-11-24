import os
import unittest
import uuid
from pathlib import Path

import psycopg
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

RUN_DB_INTEGRATION = os.getenv("LEGALCODE_RUN_DB_INTEGRATION") == "1"


@unittest.skipUnless(
    RUN_DB_INTEGRATION,
    "define LEGALCODE_RUN_DB_INTEGRATION=1 y usa una base desechable con el DDL del hito 1",
)
class IdentitySchemaIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.connection = psycopg.connect(
            dbname=os.getenv("POSTGRES_DB", "legalcode"),
            user=os.getenv("POSTGRES_USER", "legalcode_app"),
            password=os.getenv("POSTGRES_PASSWORD", "legalcode_local"),
            host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
            port=os.getenv("POSTGRES_PORT", "5432"),
        )

    @classmethod
    def tearDownClass(cls):
        cls.connection.rollback()
        cls.connection.close()

    def tearDown(self):
        self.connection.rollback()

    def _columns(self, table_name):
        rows = self.connection.execute(
            """
            SELECT column_name, data_type, udt_name, is_nullable, is_identity,
                   character_maximum_length
              FROM information_schema.columns
             WHERE table_schema = current_schema()
               AND table_name = %s
            """,
            (table_name,),
        ).fetchall()
        return {
            row[0]: {
                "data_type": row[1],
                "udt_name": row[2],
                "nullable": row[3],
                "identity": row[4],
                "max_length": row[5],
            }
            for row in rows
        }

    def test_target_is_postgresql_17(self):
        server_version = self.connection.info.server_version

        self.assertEqual(server_version // 10000, 17)

    def test_user_account_matches_unmanaged_django_field_contract(self):
        columns = self._columns("user_account")

        self.assertEqual(
            columns["id"],
            {
                "data_type": "bigint",
                "udt_name": "int8",
                "nullable": "NO",
                "identity": "YES",
                "max_length": None,
            },
        )
        self.assertEqual(columns["public_uuid"]["udt_name"], "uuid")
        self.assertEqual(columns["public_uuid"]["nullable"], "NO")
        self.assertEqual(columns["email"]["udt_name"], "citext")
        self.assertEqual(columns["password_hash"]["max_length"], 128)
        self.assertEqual(columns["password_hash"]["nullable"], "NO")
        self.assertEqual(columns["last_login"]["data_type"], "timestamp with time zone")
        self.assertEqual(columns["last_login"]["nullable"], "YES")

        primary_key_columns = self.connection.execute(
            """
            SELECT column_name
              FROM information_schema.table_constraints AS constraint_info
              JOIN information_schema.key_column_usage AS key_info
                ON constraint_info.constraint_name = key_info.constraint_name
               AND constraint_info.table_schema = key_info.table_schema
             WHERE constraint_info.table_schema = current_schema()
               AND constraint_info.table_name = 'user_account'
               AND constraint_info.constraint_type = 'PRIMARY KEY'
             ORDER BY key_info.ordinal_position
            """
        ).fetchall()
        self.assertEqual(primary_key_columns, [("id",)])

    def test_local_provider_subject_is_canonical_account_uuid(self):
        account_uuid = uuid.uuid4()
        user_id = self.connection.execute(
            """
            INSERT INTO user_account (
                public_uuid, email, full_name, password_hash, adult_declared_at
            ) VALUES (%s, %s, %s, %s, now())
            RETURNING id
            """,
            (
                account_uuid,
                f"integration-{account_uuid}@example.invalid",
                "Integration Test",
                "!integration-test-unusable-password",
            ),
        ).fetchone()[0]
        provider_subject = str(account_uuid)

        stored_subject = self.connection.execute(
            """
            INSERT INTO auth_identity (user_id, provider, provider_subject)
            VALUES (%s, 'LOCAL', %s)
            RETURNING provider_subject
            """,
            (user_id, provider_subject),
        ).fetchone()[0]

        self.assertEqual(stored_subject, provider_subject)
        self.assertEqual(uuid.UUID(stored_subject), account_uuid)
