import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from django.test import SimpleTestCase

from legalcode.core.audit import KINDS, _grade, _public_template, _template
from legalcode.core.documents import document_checksum


class InitialAuditTests(SimpleTestCase):
    def test_missing_templates_can_be_loaded_and_graded(self):
        for kind in KINDS:
            with self.subTest(kind=kind), patch("legalcode.core.audit.mongo_database") as db, patch(
                "legalcode.core.audit_defaults.transaction.atomic"
            ):
                cursor = MagicMock()
                cursor.fetchone.side_effect = [None, (1, uuid4(), 1)]
                template = _template(cursor, kind)
                self.assertEqual(template["project_type"], kind)
                self.assertEqual(document_checksum(template), template["checksum"])
                db.return_value.audit_template_versions.insert_one.assert_called_once_with(template)
                questions = _public_template(template)["questions"]
                answers = {q["publicId"]: q["options"][0]["publicId"] for q in questions}
                _, findings, summary, _ = _grade(template, answers)
                self.assertEqual(summary["global_status"], "COMPLIANT")
                self.assertEqual(len(findings), len(questions))
