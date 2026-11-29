import unicodedata
from uuid import UUID, uuid5

from django.db import IntegrityError, connection, transaction
from drf_spectacular.utils import OpenApiParameter, extend_schema
from psycopg.types.json import Jsonb
from pymongo.errors import PyMongoError
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication

from .documents import DocumentUnavailable, mongo_database, registered_document

ATTEMPT = """
SELECT attempt.id, attempt.public_uuid, course.public_uuid, version.public_uuid,
       coalesce(level.public_uuid, version.public_uuid), attempt.kind, attempt.status,
       attempt.item_count, attempt.correct_count, attempt.errors, attempt.stars, points.best_stars
FROM learning_attempt AS attempt
JOIN course_version AS version ON version.id = attempt.course_version_id
JOIN course ON course.id = version.course_id
LEFT JOIN level ON level.id = attempt.level_id
LEFT JOIN level_progress AS points ON points.level_id = attempt.level_id
                                  AND points.user_id = attempt.user_id
WHERE attempt.user_id = %s
"""


def _require_row(cursor):
    row = cursor.fetchone()
    if row is None:
        raise NotFound()
    return row


def _key(request, operation):
    try:
        key = UUID(request.headers.get("Idempotency-Key", ""))
    except ValueError as exc:
        raise ValidationError({"Idempotency-Key": "Se requiere un UUID."}) from exc
    return uuid5(request.user.public_uuid, f"{operation}:{key}")


def _result(attempt):
    return {
        "attemptPublicId": attempt[1],
        "coursePublicId": attempt[2],
        "courseVersionPublicId": attempt[3],
        "nodePublicId": attempt[4],
        "nodeKind": "MASTERY" if attempt[5] == "MASTERY" else "REGULAR",
        "status": attempt[6],
        "totalQuestions": attempt[7],
        "correctAnswers": attempt[8],
        "errors": attempt[9],
        "stars": attempt[10] or 0,
        "bestStars": attempt[11],
    }


def _exercise(cursor, attempt_id, sequence, course_uuid):
    cursor.execute(
        """
        SELECT item.id, registry.revision_uuid, registry.mongo_document_id, registry.checksum
        FROM attempt_item AS item
        JOIN document_revision_registry AS registry ON registry.revision_uuid = item.revision_uuid
        WHERE item.attempt_id = %s AND item.sequence_no = %s
          AND registry.mongo_collection = 'exercise_versions' AND registry.status = 'PUBLISHED'
        """,
        [attempt_id, sequence],
    )
    item_id, *registry = _require_row(cursor)
    document = registered_document(mongo_database().exercise_versions, registry)
    if document.get("course_uuid") != course_uuid:
        raise DocumentUnavailable()
    return item_id, document


def _options(revision, group, options):
    return [
        {"publicId": str(uuid5(revision, f"{group}:{option['id']}")), "label": option["text"]}
        for option in options
    ]


def _prompt(document):
    kind = document["type"]
    interaction = document["interaction"]
    revision = document["revision_uuid"]
    prompt = {
        "publicId": revision,
        "type": kind,
        "prompt": document["prompt"],
        "guidance": "",
        "options": [],
    }
    if kind == "TRUE_FALSE":
        prompt["options"] = _options(
            revision,
            "answer",
            [
                {"id": "true", "text": "Verdadero"},
                {"id": "false", "text": "Falso"},
            ],
        )
    elif kind == "MULTIPLE_CHOICE":
        prompt["options"] = _options(revision, "answer", interaction["options"])
    elif kind == "FILL_BLANK":
        prompt["guidance"] = interaction["template"]
    elif kind == "MATCHING":
        prompt["left"] = _options(revision, "left", interaction["left"])
        prompt["right"] = _options(revision, "right", interaction["right"])
    else:
        raise DocumentUnavailable()
    return prompt


def _evaluate(document, submitted):
    spec = document["answer_spec"]
    prompt = _prompt(document)
    revision = document["revision_uuid"]
    kind = document["type"]
    if kind in ("TRUE_FALSE", "MULTIPLE_CHOICE"):
        selections = {option["publicId"]: option["label"] for option in prompt["options"]}
        option = submitted.get("optionPublicId")
        if option not in selections:
            raise ValidationError("Selecciona una opción del reactivo.")
        expected = spec["option_id"] if kind == "MULTIPLE_CHOICE" else str(spec["value"]).lower()
        correct_id = str(uuid5(revision, f"answer:{expected}"))
        return option == correct_id, selections[correct_id]
    if kind == "FILL_BLANK":
        answer = submitted.get("answerText")
        if answer is None:
            raise ValidationError("Escribe una respuesta.")

        def normalize(text):
            text = unicodedata.normalize("NFC", text.strip())
            if not spec["accent_sensitive"]:
                text = "".join(
                    c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c)
                )
            return text if spec["case_sensitive"] else text.casefold()

        return any(normalize(answer) == normalize(value) for value in spec["accepted"]), (
            spec["accepted"][0]
        )
    left = {option["publicId"]: option["label"] for option in prompt["left"]}
    right = {option["publicId"]: option["label"] for option in prompt["right"]}
    pairs = submitted.get("pairs", {})
    if pairs.keys() != left.keys() or set(pairs.values()) != set(right):
        raise ValidationError("Relaciona cada elemento una sola vez.")
    expected = {
        str(uuid5(revision, f"left:{pair['left_id']}")): str(
            uuid5(revision, f"right:{pair['right_id']}")
        )
        for pair in spec["pairs"]
    }
    return pairs == expected, "; ".join(f"{left[a]} → {right[b]}" for a, b in expected.items())


class StartSerializer(serializers.Serializer):
    coursePublicId = serializers.UUIDField()
    nodePublicId = serializers.UUIDField()


class AnswerSerializer(serializers.Serializer):
    questionPublicId = serializers.UUIDField()
    optionPublicId = serializers.CharField(max_length=36, required=False)
    answerText = serializers.CharField(max_length=1000, required=False)
    pairs = serializers.DictField(child=serializers.CharField(max_length=36), required=False)

    def validate(self, data):
        if len(data) != 2 or len(data.get("pairs", ())) > 12:
            raise ValidationError("Envía una sola respuesta válida.")
        return data


class LearningView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    def handle_exception(self, exc):
        if isinstance(exc, (DocumentUnavailable, PyMongoError, KeyError)):
            return Response({"detail": "El contenido publicado no está disponible."}, status=503)
        if isinstance(exc, IntegrityError):
            return Response(
                {"detail": "El intento está bloqueado o la solicitud cambió."}, status=409
            )
        return super().handle_exception(exc)


IDEMPOTENCY = OpenApiParameter("Idempotency-Key", UUID, OpenApiParameter.HEADER, required=True)


class AttemptStartView(LearningView):
    @extend_schema(request=StartSerializer, parameters=[IDEMPOTENCY], responses={200: dict})
    def post(self, request):
        serializer = StartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        course_uuid, node_uuid = (
            serializer.validated_data[key] for key in ("coursePublicId", "nodePublicId")
        )
        attempt_uuid = _key(request, "attempt")
        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute(
                ATTEMPT + " AND attempt.public_uuid = %s", [request.user.pk, attempt_uuid]
            )
            attempt = cursor.fetchone()
            if attempt is not None and (attempt[2], attempt[4]) != (course_uuid, node_uuid):
                raise IntegrityError()
            if attempt is None:
                cursor.execute(
                    """
                    SELECT version.id, level.id
                    FROM course JOIN course_version AS version ON version.course_id = course.id
                    LEFT JOIN level ON level.course_version_id = version.id
                                   AND level.public_uuid = %s AND level.status = 'PUBLISHED'
                    WHERE course.public_uuid = %s AND version.status = 'PUBLISHED'
                      AND course.code IN ('LFDA', 'LFPDPPP', 'LFEA')
                      AND (level.id IS NOT NULL OR version.public_uuid = %s)
                    """,
                    [node_uuid, course_uuid, node_uuid],
                )
                version_id, level_id = _require_row(cursor)
                cursor.execute(
                    "SELECT start_learning_attempt(%s, %s, %s, %s)",
                    [request.user.pk, version_id, level_id, attempt_uuid],
                )
                cursor.execute(
                    ATTEMPT + " AND attempt.public_uuid = %s", [request.user.pk, attempt_uuid]
                )
                attempt = _require_row(cursor)
            _, document = _exercise(cursor, attempt[0], 1, course_uuid)
            result = _result(attempt)
            prompt = _prompt(document)
        return Response(
            {
                "publicId": attempt_uuid,
                "coursePublicId": course_uuid,
                "nodePublicId": node_uuid,
                "courseVersionPublicId": result["courseVersionPublicId"],
                "nodeKind": result["nodeKind"],
                "status": "IN_PROGRESS",
                "questionNumber": 1,
                "livesRemaining": 3,
                "errors": 0,
                "totalQuestions": attempt[7],
                "prompt": prompt,
            }
        )


class AttemptAnswerView(LearningView):
    @extend_schema(request=AnswerSerializer, parameters=[IDEMPOTENCY], responses={200: dict})
    def post(self, request, attempt_uuid):
        serializer = AnswerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        submitted = dict(serializer.validated_data)
        question = submitted.pop("questionPublicId")
        key = _key(request, "answer")
        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute(
                ATTEMPT + " AND attempt.public_uuid = %s", [request.user.pk, attempt_uuid]
            )
            attempt = _require_row(cursor)
            cursor.execute(
                "SELECT sequence_no FROM attempt_item WHERE attempt_id = %s AND revision_uuid = %s",
                [attempt[0], question],
            )
            (sequence,) = _require_row(cursor)
            item_id, document = _exercise(cursor, attempt[0], sequence, attempt[2])
            correct, solution = _evaluate(document, submitted)
            cursor.execute(
                "SELECT record_attempt_answer(%s, %s, %s, %s, %s)",
                [request.user.pk, item_id, key, Jsonb(submitted), correct],
            )
            cursor.execute(
                """
                SELECT count(*) FILTER (WHERE NOT answer.is_correct)
                FROM attempt_item AS item JOIN attempt_answer AS answer
                  ON answer.attempt_item_id = item.id
                WHERE item.attempt_id = %s AND item.sequence_no <= %s
                """,
                [attempt[0], sequence],
            )
            (wrong,) = cursor.fetchone()
            ended = wrong == 3 or sequence == attempt[7]
            result = None
            next_prompt = None
            if ended:
                cursor.execute(
                    ATTEMPT + " AND attempt.public_uuid = %s", [request.user.pk, attempt_uuid]
                )
                result = _result(_require_row(cursor))
            else:
                _, following = _exercise(cursor, attempt[0], sequence + 1, attempt[2])
                next_prompt = _prompt(following)
            cursor.execute(
                """
                SELECT source.legal_code, source.article FROM revision_legal_basis AS basis
                JOIN legal_source AS source ON source.id = basis.legal_source_id
                WHERE basis.revision_uuid = %s
                ORDER BY basis.is_primary DESC, source.id LIMIT 1
                """,
                [question],
            )
            legal = _require_row(cursor)
            feedback = document["feedback"]["correct" if correct else "incorrect"]
            if not correct:
                feedback = f"{feedback} Respuesta correcta: {solution}"
        return Response(
            {
                "correct": correct,
                "feedback": feedback,
                "legalReference": f"{legal[0]} · art. {legal[1]}",
                "livesRemaining": 3 - wrong,
                "status": result["status"] if result else "IN_PROGRESS",
                "nextQuestionNumber": None if ended else sequence + 1,
                "nextPrompt": next_prompt,
                "result": result,
            }
        )


class LatestResultView(LearningView):
    @extend_schema(responses={200: dict, 204: None})
    def get(self, request, course_uuid, node_uuid):
        with connection.cursor() as cursor:
            cursor.execute(
                ATTEMPT
                + """
                AND course.public_uuid = %s
                AND coalesce(level.public_uuid, version.public_uuid) = %s
                AND attempt.status IN ('PASSED', 'FAILED')
                ORDER BY attempt.finished_at DESC, attempt.id DESC LIMIT 1
                """,
                [request.user.pk, course_uuid, node_uuid],
            )
            attempt = cursor.fetchone()
        return Response(_result(attempt)) if attempt else Response(status=204)
