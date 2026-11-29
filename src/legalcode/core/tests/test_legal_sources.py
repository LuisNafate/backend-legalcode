import json
from pathlib import Path

from django.test import SimpleTestCase

from legalcode.core.legal_sources import parse_sources, stable_public_uuid

TEMPLATE = Path(__file__).resolve().parents[4] / "docs/templates/fuentes-legales.json"


def source(**changes):
    row = {
        "legalCode": "lfda",
        "article": "Artículo 13",
        "didacticSummary": "Resumen ficticio para pruebas.",
        "officialExcerpt": "Extracto ficticio.",
        "officialUrl": "https://example.test/ley",
        "retrievedAt": "2026-11-01",
        "effectiveFrom": "2020-01-01",
    }
    row.update(changes)
    return {key: value for key, value in row.items() if value is not ...}


class ParseSourcesTests(SimpleTestCase):
    def test_valid_row_gets_stable_uuid_checksum_and_defaults(self):
        rows, errors = parse_sources(json.dumps([source()]))

        self.assertEqual(errors, [])
        row = rows[0]
        self.assertEqual((row.legal_code, row.revision, row.effective_to), ("LFDA", 1, None))
        self.assertEqual(row.public_uuid, stable_public_uuid("LFDA", "artículo  13"))
        self.assertRegex(row.checksum, r"^[0-9a-f]{64}$")
        again, _ = parse_sources(json.dumps([source()]))
        self.assertEqual(again[0].checksum, row.checksum)
        changed, _ = parse_sources(json.dumps([source(didacticSummary="Otro resumen.")]))
        self.assertNotEqual(changed[0].checksum, row.checksum)

    def test_reports_each_failing_row_with_its_field(self):
        content = json.dumps([
            source(),
            source(
                article="Artículo 14", officialUrl="ftp://example.test", retrievedAt="2099-01-01"
            ),
            source(article=..., effectiveTo="2019-01-01", revision=0, extra="x"),
            source(legalCode="LFEA", article="Artículo 13", officialExcerpt="x" * 1001),
        ])

        rows, errors = parse_sources(content)

        self.assertEqual([row.number for row in rows], [1])
        joined = "\n".join(errors)
        self.assertIn("Fila 2 (LFDA · Artículo 14): officialUrl: usa una URL http(s)", joined)
        self.assertIn("Fila 2 (LFDA · Artículo 14): retrievedAt: no puede ser una fecha", joined)
        self.assertIn("Fila 3 (LFDA · ?): article: es obligatorio", joined)
        self.assertIn("Fila 3 (LFDA · ?): campos desconocidos: extra", joined)
        self.assertIn("Fila 3 (LFDA · ?): effectiveTo: no puede ser anterior", joined)
        self.assertIn("Fila 3 (LFDA · ?): revision: debe ser un entero", joined)
        self.assertIn("Fila 4 (LFEA · Artículo 13): officialExcerpt: admite hasta 1000", joined)

    def test_rejects_duplicate_articles_and_template_placeholders(self):
        rows, errors = parse_sources(json.dumps([source(), source(article=" artículo   13 ")]))
        self.assertIn("el artículo ya aparece en la fila 1", errors[0])

        rows, errors = parse_sources(TEMPLATE.read_text(encoding="utf-8"))
        self.assertEqual(rows, [])
        self.assertTrue(any("sustituye el texto de la plantilla" in error for error in errors))

    def test_malformed_url_and_repeated_public_id_are_row_errors(self):
        shared = "11111111-1111-4111-8111-111111111111"
        content = json.dumps([
            source(officialUrl="http://[::1"),
            source(article="Artículo 20", publicId=shared),
            source(article="Artículo 21", publicId=shared),
        ])

        rows, errors = parse_sources(content)

        self.assertEqual([row.number for row in rows], [2])
        self.assertIn("Fila 1 (LFDA · Artículo 13): officialUrl: usa una URL http(s)", errors[0])
        self.assertIn("Fila 3 (LFDA · Artículo 21): el publicId y la revisión", errors[1])

    def test_rejects_non_list_or_invalid_json(self):
        self.assertIn("no es JSON válido", parse_sources("{")[1][0])
        self.assertIn("lista JSON", parse_sources("{}")[1][0])
