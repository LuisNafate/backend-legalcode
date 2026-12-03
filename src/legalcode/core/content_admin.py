import csv
import hashlib
import io
import json
from collections import Counter
from datetime import UTC
from uuid import uuid5
from pathlib import Path
from django.core.management import call_command, CommandError

from bson import ObjectId
from django.db import connection, transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from pymongo.errors import BulkWriteError, PyMongoError
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.services import IdentityServiceError, _reserve_or_replay
from legalcode.identity.sessions import LegalCodeSessionAuthentication

from .administration import _require_admin
from .documents import DocumentUnavailable, document_checksum, mongo_database, registered_document
from .learning import _key

SCOPE = "admin.course_publication"
MAX_ROWS = 200
KINDS = ("MULTIPLE_CHOICE", "TRUE_FALSE", "FILL_BLANK", "MATCHING")


class PublicationInput(serializers.Serializer):
    coursePublicId = serializers.UUIDField()
    format = serializers.ChoiceField(choices=("JSON", "CSV"))
    content = serializers.CharField(max_length=450_000, trim_whitespace=False)


class ExerciseInput(serializers.Serializer):
    level = serializers.IntegerField(min_value=0, max_value=20)
    levelTitle = serializers.CharField(max_length=160, allow_blank=True)
    type = serializers.ChoiceField(choices=KINDS)
    prompt = serializers.CharField(max_length=2000)
    options = serializers.JSONField()
    answer = serializers.JSONField()
    correctFeedback = serializers.CharField(max_length=2000)
    incorrectFeedback = serializers.CharField(max_length=2000)
    sourcePublicId = serializers.UUIDField()
    difficulty = serializers.ChoiceField(choices=("BASIC", "INTERMEDIATE", "ADVANCED"))


def _text(value):
    return isinstance(value, str) and 0 < len(value.strip()) <= 1000


def _texts(values, low, high):
    return (
        isinstance(values, list)
        and low <= len(values) <= high
        and all(_text(value) for value in values)
        and len({value.strip() for value in values}) == len(values)
    )


def _options(values):
    return [{"id": str(index), "text": value.strip()} for index, value in enumerate(values)]


def _interaction(kind, options, answer):
    if kind == "TRUE_FALSE":
        if options != [] or not isinstance(answer, bool):
            raise ValidationError({"answer": "Usa true o false y deja options como []."})
        return {}, {"value": answer}
    if kind == "MULTIPLE_CHOICE":
        if not _texts(options, 2, 8):
            raise ValidationError({"options": "Escribe entre 2 y 8 opciones distintas."})
        if type(answer) is not int or not 1 <= answer <= len(options):
            raise ValidationError({"answer": "Usa el número de la opción correcta desde 1."})
        return {"options": _options(options)}, {"option_id": str(answer - 1)}
    if kind == "FILL_BLANK":
        if not _text(options):
            raise ValidationError({"options": "Escribe la frase con el espacio por completar."})
        if not _texts(answer, 1, 10):
            raise ValidationError({"answer": "Incluye de 1 a 10 respuestas distintas."})
        return {"template": options.strip()}, {
            "accepted": [value.strip() for value in answer],
            "case_sensitive": False,
            "accent_sensitive": False,
        }
    if (
        not isinstance(options, dict)
        or set(options) != {"left", "right"}
        or not _texts(options["left"], 2, 12)
        or not _texts(options["right"], 2, 12)
        or len(options["left"]) != len(options["right"])
    ):
        raise ValidationError({"options": "Incluye dos columnas distintas de igual tamaño."})
    size = len(options["left"])
    if (
        not isinstance(answer, list)
        or len(answer) != size
        or any(type(value) is not int for value in answer)
        or set(answer) != set(range(1, size + 1))
    ):
        raise ValidationError({"answer": "Relaciona cada elemento con una posición única desde 1."})
    return {group: _options(values) for group, values in options.items()}, {
        "pairs": [
            {"left_id": str(index), "right_id": str(value - 1)}
            for index, value in enumerate(answer)
        ],
    }


def _parse_rows(format_name, content):
    try:
        if format_name == "JSON":
            rows = json.loads(content)
            if not isinstance(rows, list):
                raise ValueError()
            return list(enumerate(rows, start=1))
        reader = csv.DictReader(io.StringIO(content.lstrip("\ufeff"), newline=""), strict=True)
        columns = set(ExerciseInput().fields)
        if set(reader.fieldnames or []) != columns or len(reader.fieldnames) != len(columns):
            raise ValidationError(
                {"content": "Encabezados CSV requeridos: " + ", ".join(sorted(columns))}
            )
        rows = []
        while len(rows) <= MAX_ROWS:
            line = reader.line_num + 1
            row = next(reader, None)
            if row is None:
                break
            for field in ("options", "answer"):
                try:
                    row[field] = json.loads(row[field])
                except (TypeError, ValueError, RecursionError):
                    raise ValidationError(
                        {
                            "errors": [
                                {
                                    "line": line,
                                    "field": field,
                                    "message": "Escribe un valor JSON válido.",
                                }
                            ]
                        }
                    ) from None
            rows.append((line, row))
        return rows
    except (ValueError, RecursionError, csv.Error) as cause:
        raise ValidationError(
            {"content": "El archivo no tiene el formato seleccionado."}
        ) from cause


def _validated_rows(format_name, content):
    rows = _parse_rows(format_name, content)
    if not 40 <= len(rows) <= MAX_ROWS:
        raise ValidationError({"content": f"Se requieren entre 40 y {MAX_ROWS} reactivos."})
    valid, errors, levels = [], [], {}
    for line, row in rows:
        serializer = ExerciseInput(data=row)
        try:
            serializer.is_valid(raise_exception=True)
            if set(row) != set(serializer.fields):
                raise ValidationError(
                    {"row": "Cada fila debe tener únicamente los campos definidos."}
                )
            item = serializer.validated_data
            level = item["level"]
            title = item["levelTitle"]
            if level == 0 and title or level > 0 and not title:
                raise ValidationError(
                    {"levelTitle": "Indica un título solo para reactivos con nivel."}
                )
            if level and levels.setdefault(level, title) != title:
                raise ValidationError(
                    {"levelTitle": "El título debe coincidir entre filas del nivel."}
                )
            interaction, solution = _interaction(item["type"], item["options"], item["answer"])
            valid.append((line, item, interaction, solution))
        except ValidationError as exc:
            for field, messages in exc.detail.items():
                message = messages[0] if isinstance(messages, list) else messages
                errors.append({"line": line, "field": field, "message": str(message)})
    if errors:
        raise ValidationError({"errors": errors})
    counts = Counter(item["level"] for _, item, _, _ in valid)
    if not levels or set(levels) != set(range(1, len(levels) + 1)):
        raise ValidationError({"level": "Incluye al menos un nivel y numéralos consecutivamente."})
    if any(counts[level] != 10 for level in levels) or counts[0] < 20:
        raise ValidationError(
            {"level": "Cada nivel necesita 10 reactivos y el banco 20 fuera de nivel."}
        )
    return valid, levels


def _sources(cursor, code, lock=False):
    cursor.execute(
        """
        SELECT id, public_uuid, revision, article FROM legal_source
        WHERE legal_code=%s AND status='PUBLISHED' ORDER BY article
        """
        + (" FOR SHARE" if lock else ""),
        [code],
    )
    return {source[1]: source for source in cursor.fetchall()}


def _publication(cursor, version_uuid):
    cursor.execute(
        """
        SELECT course.public_uuid, version.version_no, count(item.revision_uuid)
        FROM course_version version JOIN course ON course.id=version.course_id
        JOIN mastery_pool_item item ON item.course_version_id=version.id
        WHERE version.public_uuid=%s GROUP BY course.public_uuid,version.version_no
        """,
        [version_uuid],
    )
    course, number, count = cursor.fetchone()
    return {
        "coursePublicId": course,
        "versionPublicId": version_uuid,
        "version": number,
        "items": count,
    }


def _revision(cursor, writes, moment, entity, number, kind, collection, body, source=None):
    revision = uuid5(entity, f"revision:{number}")
    document_id = ObjectId(revision.hex[:24])
    document = {
        "_id": document_id,
        "revision_uuid": revision,
        "revision": number,
        "schema_version": 1,
        "status": "PUBLISHED",
        "created_at": moment,
        "published_at": moment,
        **body,
    }
    if source:
        document["legal_basis"] = [
            {"source_uuid": source[1], "revision": source[2], "is_primary": True}
        ]
    checksum = document["checksum"] = document_checksum(document)
    cursor.execute(
        """
        INSERT INTO document_revision_registry(
            revision_uuid,entity_uuid,entity_type,mongo_collection,mongo_document_id,
            revision_no,schema_version,checksum)
        VALUES (%s,%s,%s,%s,%s,%s,1,%s)
        """,
        [revision, entity, kind, collection, str(document_id), number, checksum],
    )
    if source:
        cursor.execute(
            "INSERT INTO revision_legal_basis VALUES (%s,%s,true)",
            [revision, source[0]],
        )
    cursor.execute(
        "UPDATE document_revision_registry SET status='PUBLISHED' WHERE revision_uuid=%s",
        [revision],
    )
    writes.setdefault(collection, []).append(document)
    return revision, checksum


def _insert_or_verify(collection, documents):
    try:
        collection.insert_many(documents, ordered=False)
    except BulkWriteError as exc:
        if exc.details["writeConcernErrors"] or any(
            failure["code"] != 11000 for failure in exc.details["writeErrors"]
        ):
            raise
        for document in documents:
            registered_document(
                collection, (document["revision_uuid"], str(document["_id"]), document["checksum"]),
            )


def _publish(request, data):
    identifier = _key(request, "publish-course")
    course_uuid = data["coursePublicId"]
    content = data["content"]
    canonical = json.dumps(data, sort_keys=True, ensure_ascii=False, default=str).encode()
    rows, titles = _validated_rows(data["format"], content)
    with transaction.atomic(), connection.cursor() as cursor:
        _require_admin(cursor, request.user.pk)
        cursor.execute("SELECT id,code FROM course WHERE public_uuid=%s FOR UPDATE", [course_uuid])
        course = cursor.fetchone()
        if not course:
            raise NotFound()
        course_id, code = course
        key_hash, replay = _reserve_or_replay(cursor, str(identifier), canonical, scope=SCOPE)
        if replay:
            return _publication(cursor, replay.account_uuid)
        cursor.execute("SELECT 1 FROM import_batch WHERE public_uuid=%s", [identifier])
        if cursor.fetchone():
            raise IdentityServiceError(
                "PUBLICATION_KEY_EXPIRED", "Consulta la versión publicada.", 409
            )
        sources = _sources(cursor, code, lock=True)
        errors = [
            {
                "line": line,
                "field": "sourcePublicId",
                "message": "Selecciona una fuente publicada del curso.",
            }
            for line, item, _, _ in rows
            if item["sourcePublicId"] not in sources
        ]
        if errors:
            raise ValidationError({"errors": errors})
        cursor.execute(
            "SELECT coalesce(max(version_no),0)+1 FROM course_version WHERE course_id=%s",
            [course_id],
        )
        next_version = cursor.fetchone()[0]
        mongo = mongo_database()
        publish_id = uuid5(identifier, hashlib.sha256(canonical).hexdigest())
        candidate = mongo.course_publications.find_one({"publication_uuid": publish_id})
        if candidate:
            number = candidate["course_version"]
            if number < next_version:
                raise IdentityServiceError(
                    "PUBLICATION_VERSION_SUPERSEDED",
                    "Ya se publicó una versión más reciente.",
                    409,
                )
            moment = candidate["created_at"].replace(tzinfo=UTC)
        else:
            latest = mongo.course_publications.find_one(
                {"course_uuid": course_uuid}, {"course_version": 1}, sort=[("course_version", -1)],
            )
            number = max(next_version, latest["course_version"] + 1) if latest else next_version
            moment = timezone.now().replace(microsecond=0)
        version_uuid = uuid5(course_uuid, f"course-version:{number}")
        cursor.execute(
            "INSERT INTO course_version(public_uuid,course_id,version_no) "
            "VALUES (%s,%s,%s) RETURNING id",
            [version_uuid, course_id, number],
        )
        version_id = cursor.fetchone()[0]
        levels, level_items, pool = {}, {level: [] for level in titles}, []
        for level, title in sorted(titles.items()):
            level_uuid = uuid5(version_uuid, f"level:{level}")
            cursor.execute(
                """
                INSERT INTO level(public_uuid,course_version_id,position,title,status)
                VALUES (%s,%s,%s,%s,'PUBLISHED') RETURNING id
                """,
                [level_uuid, version_id, level, title],
            )
            levels[level] = cursor.fetchone()[0], level_uuid

        writes = {}
        for index, (_, item, interaction, answer) in enumerate(rows, start=1):
            level = item["level"]
            entity = uuid5(version_uuid, f"exercise:{index}")
            body = {
                "exercise_uuid": entity,
                "course_uuid": course_uuid,
                "type": item["type"],
                "prompt": item["prompt"],
                "interaction": interaction,
                "answer_spec": answer,
                "difficulty": item["difficulty"],
                "feedback": {
                    "correct": item["correctFeedback"],
                    "incorrect": item["incorrectFeedback"],
                },
            }
            if level:
                body["level_uuid"] = levels[level][1]
            revision, _ = _revision(
                cursor,
                writes,
                moment,
                entity,
                1,
                "EXERCISE",
                "exercise_versions",
                body,
                source=sources[item["sourcePublicId"]],
            )
            if level:
                level_items[level].append(revision)
                cursor.execute(
                    "INSERT INTO level_item_ref VALUES (%s,%s,%s)",
                    [levels[level][0], len(level_items[level]), revision],
                )
            cursor.execute(
                "INSERT INTO mastery_pool_item VALUES (%s,%s,%s)",
                [version_id, revision, bool(level)],
            )
            pool.append(revision)

        manifests = []
        for level, (_, level_uuid) in levels.items():
            entity = uuid5(level_uuid, "manifest")
            revision, _ = _revision(
                cursor,
                writes,
                moment,
                entity,
                1,
                "LEVEL_MANIFEST",
                "level_manifests",
                {
                    "manifest_uuid": entity,
                    "course_uuid": course_uuid,
                    "level_uuid": level_uuid,
                    "course_version": number,
                    "level_revision": 1,
                    "exercise_revisions": level_items[level],
                    "intro_blocks": [],
                    "published_by": request.user.public_uuid,
                },
            )
            manifests.append(revision)
        cursor.execute(
            """
            SELECT registry.revision_uuid, registry.mongo_document_id, registry.checksum
            FROM course_version version JOIN document_revision_registry registry
                ON registry.revision_uuid=version.publication_uuid
            WHERE version.course_id=%s AND version.status='PUBLISHED'
            ORDER BY version.version_no DESC LIMIT 1
            """,
            [course_id],
        )
        previous = cursor.fetchone()
        glossary = (
            registered_document(mongo.course_publications, previous)["glossary_revision_uuids"]
            if previous
            else []
        )
        revision, checksum = _revision(
            cursor,
            writes,
            moment,
            course_uuid,
            number,
            "COURSE_PUBLICATION",
            "course_publications",
            {
                "publication_uuid": publish_id,
                "course_uuid": course_uuid,
                "course_version": number,
                "level_manifest_uuids": manifests,
                "mastery_pool": pool,
                "glossary_revision_uuids": glossary,
                "grading": {"activities_weight": 40, "exam_weight": 60, "mastery_size": 20},
            },
        )
        cursor.execute(
            "UPDATE course_version SET status='PUBLISHED',publication_uuid=%s,checksum=%s "
            "WHERE id=%s",
            [revision, checksum, version_id],
        )
        cursor.execute(
            """
            INSERT INTO import_batch(public_uuid,content_type,format,file_name,file_sha256,
                status,total_rows,uploaded_by,finished_at)
            VALUES (%s,'EXERCISE',%s,%s,%s,'APPLIED',%s,%s,now())
            """,
            [
                identifier,
                data["format"],
                f"ejercicios.{data['format'].lower()}",
                hashlib.sha256(content.encode()).hexdigest(),
                len(rows),
                request.user.pk,
            ],
        )
        cursor.execute(
            """
            UPDATE idempotency_record SET status='COMPLETED',resource_public_uuid=%s,http_status=201
            WHERE scope=%s AND key_hash=%s
            """,
            [version_uuid, SCOPE, key_hash],
        )
        cursor.execute("SET CONSTRAINTS ALL IMMEDIATE")
        # The insert-only candidate preserves this request's number and timestamps across retries.
        # A candidate with no committed PostgreSQL registry remains invisible to students.
        _insert_or_verify(mongo.course_publications, writes.pop("course_publications"))
        for collection, operations in writes.items():
            _insert_or_verify(mongo[collection], operations)
        return _publication(cursor, version_uuid)


class AdminContentView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(operation_id="listAdminCourses", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        with connection.cursor() as cursor:
            _require_admin(cursor, request.user.pk)
            cursor.execute("""
                SELECT public_uuid,code,title,NOT EXISTS (
                    SELECT 1 FROM course_version v WHERE v.course_id=course.id AND v.status='PUBLISHED'
                ) FROM course ORDER BY title
            """)
            courses = [
                {
                    "publicId": uuid,
                    "title": title,
                    "prepared": unpublished and code in PREPARED,
                    "sources": [
                        {"publicId": source[1], "article": source[3]}
                        for source in _sources(cursor, code).values()
                    ],
                }
                for uuid, code, title, unpublished in cursor.fetchall()
            ]
        return Response(courses, headers={"Cache-Control": "no-store"})

    @extend_schema(
        operation_id="publishAdminCourse",
        request=PublicationInput,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        with connection.cursor() as cursor:
            _require_admin(cursor, request.user.pk)
        serializer = PublicationInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            return Response(_publish(request, serializer.validated_data), status=201)
        except IdentityServiceError as exc:
            return Response({"detail": str(exc)}, status=exc.http_status)
        except (DocumentUnavailable, PyMongoError):
            return Response({"detail": "La publicación documental no está disponible."}, status=503)

PREPARED = {"LFEA", "LFPDPPP"}


class PreparedCourseView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(request=None, responses={200: OpenApiTypes.OBJECT, 201: OpenApiTypes.OBJECT})
    def post(self, request, course_uuid):
        with transaction.atomic(), connection.cursor() as cursor:
            _require_admin(cursor, request.user.pk)
            cursor.execute("SELECT id, code FROM course WHERE public_uuid=%s FOR UPDATE", [course_uuid])
            course = cursor.fetchone()
            if not course or course[1] not in PREPARED:
                raise NotFound()
            cursor.execute("SELECT public_uuid FROM course_version WHERE course_id=%s "
                           "AND status='PUBLISHED' ORDER BY version_no DESC LIMIT 1", [course[0]])
            existing = cursor.fetchone()
            if existing:
                return Response(_publication(cursor, existing[0]))
            folder = Path("docs/content") / course[1].lower()
            try:
                call_command("load_legal_sources", str(folder / "fuentes.json"), uploaded_by=request.user.email)
                data = {"coursePublicId": course_uuid, "format": "JSON",
                        "content": (folder / "reactivos.json").read_text(encoding="utf-8")}
                result = _publish(request, data)
            except (CommandError, OSError, DocumentUnavailable, PyMongoError) as exc:
                from rest_framework.exceptions import APIException
                raise APIException("No se pudo cargar el material preparado.") from exc
            return Response(result, status=201)
