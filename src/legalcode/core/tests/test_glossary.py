import json
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.conf import settings
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from legalcode.core import glossary


class GlossaryTests(SimpleTestCase):
    @override_settings(BACKEND_DIR="installed-in-site-packages")
    def test_courses_with_empty_glossaries_return_the_bundled_terms(self):
        for code in ("LFDA", "LFPDPPP", "LFEA"):
            with self.subTest(code=code):
                course_uuid = uuid4()
                publication = {
                    "course_uuid": course_uuid,
                    "course_version": 1,
                    "glossary_revision_uuids": [],
                }
                with (
                    patch.object(glossary, "connection") as connection,
                    patch.object(glossary, "mongo_database") as mongo,
                    patch.object(glossary, "registered_document", return_value=publication),
                ):
                    sql = connection.cursor.return_value.__enter__.return_value
                    sql.fetchone.return_value = (1, uuid4(), "document", "checksum", code)
                    request = APIRequestFactory().get("/")
                    force_authenticate(request, user=SimpleNamespace(is_authenticated=True))
                    response = glossary.GlossaryView.as_view()(request, course_uuid=course_uuid)
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(len(response.data), 10)
                    self.assertEqual(len({row["publicId"] for row in response.data}), 10)
                    self.assertEqual(response.data, glossary.published_glossary(course_uuid))
                    mongo.return_value.glossary_entry_versions.find.assert_not_called()

                path = settings.COURSE_CONTENT_DIR / code.lower() / "fuentes.json"
                sources = json.loads(path.read_text(encoding="utf-8"))
                references = {f"{code} · {source['article']}" for source in sources}
                self.assertTrue(all(row["legalReference"] in references for row in response.data))

    def test_course_with_no_publication_stays_unavailable(self):
        with patch.object(glossary, "connection") as connection:
            sql = connection.cursor.return_value.__enter__.return_value
            sql.fetchone.return_value = None
            self.assertIsNone(glossary.published_glossary(uuid4()))
