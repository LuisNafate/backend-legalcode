from datetime import datetime, timezone
from hashlib import sha256
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.core import signing
from django.test import SimpleTestCase

from legalcode.core import certificates as cert


class CertificateStorageTests(SimpleTestCase):
    def setUp(self):
        self.identifier = uuid4()
        user = SimpleNamespace(pk=1, public_uuid=uuid4())
        key = signing.dumps(
            {"certificate": str(self.identifier), "owner": str(user.public_uuid)}, salt=cert.SALT
        )
        self.request = SimpleNamespace(user=user, query_params={"key": key})
        issued = datetime(2026, 11, 30, tzinfo=timezone.utc)
        self.pdf = cert.certificate_pdf(
            holder="Alix", title="LFDA", version=1, folio="LC-2026-000001",
            issued_at=issued.astimezone(ZoneInfo("America/Mexico_City")),
            verification_url=cert.verification_url(self.identifier),
        )
        self.row = [
            self.identifier, "LC-2026-000001", "VALID", "Alix", "LFDA", "LFDA",
            uuid4(), 1, issued, "certificates/test.pdf", sha256(self.pdf).hexdigest(), None,
        ]

    def download(self):
        cursor = MagicMock()
        cursor.fetchone.return_value = self.row
        with patch.object(cert.connection, "cursor") as connect:
            connect.return_value.__enter__.return_value = cursor
            response = cert.CertificatePdfView().get(self.request, self.identifier)
        return response, cursor

    def test_download_database_copy_without_filesystem(self):
        self.row[11] = memoryview(self.pdf)
        with patch.object(cert, "storages", {}) as _:
            response, _cursor = self.download()
        self.assertEqual(b"".join(response.streaming_content), self.pdf)

    def test_missing_legacy_file_restored_with_original_digest(self):
        private = MagicMock()
        private.open.side_effect = FileNotFoundError
        with patch.object(cert, "storages", {"private": private}):
            response, cursor = self.download()
        self.assertEqual(b"".join(response.streaming_content), self.pdf)
        self.assertEqual(cursor.execute.call_args.args[1][0], self.pdf)

    def test_mismatched_legacy_digest_is_never_replaced(self):
        self.row[10] = "0" * 64
        private = MagicMock()
        private.open.side_effect = FileNotFoundError
        with patch.object(cert, "storages", {"private": private}):
            response, cursor = self.download()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(cursor.execute.call_count, 1)
