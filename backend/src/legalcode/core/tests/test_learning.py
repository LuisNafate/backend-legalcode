from uuid import uuid4

from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from legalcode.core.learning import _evaluate, _prompt


class GradingTests(SimpleTestCase):
    def exercise(self, kind, interaction, spec):
        return {
            "revision_uuid": uuid4(),
            "type": kind,
            "prompt": "Ejemplo",
            "interaction": interaction,
            "answer_spec": spec,
        }

    def test_options_are_public_and_solution_is_only_returned_after_answer(self):
        cases = (
            ("TRUE_FALSE", {}, {"value": False}),
            (
                "MULTIPLE_CHOICE",
                {
                    "options": [
                        {"id": "a", "text": "Uno"},
                        {"id": "b", "text": "Dos"},
                    ]
                },
                {"option_id": "b"},
            ),
        )
        for kind, interaction, spec in cases:
            with self.subTest(kind=kind):
                document = self.exercise(kind, interaction, spec)
                public = _prompt(document)
                self.assertNotIn("answer_spec", public)
                wrong, right = public["options"]
                self.assertFalse(_evaluate(document, {"optionPublicId": wrong["publicId"]})[0])
                self.assertEqual(
                    _evaluate(document, {"optionPublicId": right["publicId"]}),
                    (True, right["label"]),
                )

    def test_fill_respects_case_and_accents(self):
        spec = {"accepted": ["Ética"], "case_sensitive": False, "accent_sensitive": False}
        document = self.exercise("FILL_BLANK", {"template": "___"}, spec)
        self.assertTrue(_evaluate(document, {"answerText": " etica "})[0])
        spec["case_sensitive"] = True
        self.assertFalse(_evaluate(document, {"answerText": "etica"})[0])
        spec["accent_sensitive"] = True
        self.assertFalse(_evaluate(document, {"answerText": "Etica"})[0])

    def test_matching_requires_a_bijection(self):
        side = [{"id": "a", "text": "Uno"}, {"id": "b", "text": "Dos"}]
        document = self.exercise(
            "MATCHING",
            {"left": side, "right": side},
            {
                "pairs": [{"left_id": "a", "right_id": "b"}, {"left_id": "b", "right_id": "a"}],
            },
        )
        public = _prompt(document)
        left = [item["publicId"] for item in public["left"]]
        right = [item["publicId"] for item in public["right"]]
        pairs = dict(zip(left, reversed(right), strict=True))
        self.assertTrue(_evaluate(document, {"pairs": pairs})[0])
        with self.assertRaises(ValidationError):
            _evaluate(document, {"pairs": dict.fromkeys(left, right[0])})
