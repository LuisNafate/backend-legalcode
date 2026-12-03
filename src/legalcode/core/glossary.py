import json
from functools import lru_cache
from pathlib import Path
from uuid import uuid5

from bson import ObjectId
from django.conf import settings
from django.db import connection
from drf_spectacular.utils import extend_schema
from pymongo.errors import PyMongoError
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication

from .documents import (
    DocumentUnavailable,
    mongo_database,
    registered_document,
    verify_document,
)


@lru_cache(maxsize=3)
def _bundled_glossary(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise DocumentUnavailable() from exc


def published_glossary(course_uuid):
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT version.version_no, registry.revision_uuid, registry.mongo_document_id,
                   registry.checksum, course.code
            FROM course JOIN course_version AS version ON version.course_id = course.id
            JOIN document_revision_registry AS registry
              ON registry.revision_uuid = version.publication_uuid
             AND registry.mongo_collection = 'course_publications'
             AND registry.status = 'PUBLISHED'
            WHERE course.public_uuid = %s AND version.status = 'PUBLISHED'
              AND course.code IN ('LFDA', 'LFPDPPP', 'LFEA')
            ORDER BY version.version_no DESC LIMIT 1
            """,
            [course_uuid],
        )
        registry = cursor.fetchone()
        if registry is None:
            return None
        mongo = mongo_database()
        publication = registered_document(mongo.course_publications, registry[1:4])
        if (
            publication["course_uuid"] != course_uuid
            or publication["course_version"] != registry[0]
        ):
            raise DocumentUnavailable()
        revisions = publication["glossary_revision_uuids"]
        if not revisions:
            # A course-wide glossary can accompany immutable publications with no own terms.
            code = registry[4]
            return [
                {
                    "publicId": uuid5(course_uuid, f"glossary:{entry['term']}"),
                    "term": entry["term"],
                    "definition": entry["definition"],
                    "legalReference": f"{code} · {entry['article']}",
                }
                for entry in _bundled_glossary(
                    settings.COURSE_CONTENT_DIR / code.lower() / "glosario.json"
                )
            ]
        cursor.execute(
            """
            SELECT revision_uuid, mongo_document_id, checksum
            FROM document_revision_registry
            WHERE revision_uuid = ANY(%s) AND mongo_collection = 'glossary_entry_versions'
              AND status = 'PUBLISHED'
            """,
            [revisions],
        )
        entries = {revision: (ObjectId(object_id), checksum)
                   for revision, object_id, checksum in cursor.fetchall()}
        if set(entries) != set(revisions):
            raise DocumentUnavailable()
        documents = {
            document["_id"]: document for document in mongo.glossary_entry_versions.find(
                {"_id": {"$in": [entry[0] for entry in entries.values()]}}
            )
        }
        cursor.execute(
            """
            SELECT DISTINCT ON (basis.revision_uuid) basis.revision_uuid,
                   source.legal_code, source.article
            FROM revision_legal_basis AS basis
            JOIN legal_source AS source ON source.id = basis.legal_source_id
            WHERE basis.revision_uuid = ANY(%s)
            ORDER BY basis.revision_uuid, basis.is_primary DESC, source.id
            """,
            [revisions],
        )
        references = {revision: f"{code} · art. {article}"
                      for revision, code, article in cursor.fetchall()}
        if set(references) != set(revisions):
            raise DocumentUnavailable()
        result = []
        for revision in revisions:
            object_id, checksum = entries[revision]
            document = verify_document(documents.get(object_id), revision, checksum)
            if document.get("course_uuid", course_uuid) != course_uuid:
                raise DocumentUnavailable()
            result.append({
                "publicId": document["entry_uuid"],
                "term": document["term"],
                "definition": document["definition"],
                "legalReference": references[revision],
            })
        return result


class GlossaryEntrySerializer(serializers.Serializer):
    publicId = serializers.UUIDField()
    term = serializers.CharField()
    definition = serializers.CharField()
    legalReference = serializers.CharField()


class GlossaryView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(
        responses={200: GlossaryEntrySerializer(many=True), 404: None, 503: None}, tags=["Cursos"]
    )
    def get(self, request, course_uuid):
        try:
            glossary = published_glossary(course_uuid)
        except (DocumentUnavailable, PyMongoError, KeyError, TypeError):
            return Response({"detail": "El glosario publicado no está disponible."}, status=503)
        if glossary is None:
            return Response({"detail": "Curso no encontrado."}, status=404)
        return Response(glossary)
