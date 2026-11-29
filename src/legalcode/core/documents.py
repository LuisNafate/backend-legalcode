import hashlib
from functools import lru_cache

from bson import ObjectId, json_util
from bson.binary import UuidRepresentation
from bson.json_util import CANONICAL_JSON_OPTIONS
from django.conf import settings
from pymongo import MongoClient

CANONICAL_OPTIONS = CANONICAL_JSON_OPTIONS.with_options(
    uuid_representation=UuidRepresentation.STANDARD
)


class DocumentUnavailable(Exception):
    pass


@lru_cache(maxsize=2)
def _client(uri):
    return MongoClient(
        uri, uuidRepresentation="standard", serverSelectionTimeoutMS=2500, timeoutMS=5000
    )


def mongo_database():
    if not settings.MONGO_URI:
        raise DocumentUnavailable()
    return _client(settings.MONGO_URI)[settings.MONGO_DATABASE]


def document_checksum(document):
    # Match the publisher's canonical Extended JSON in database/tools/documents.py.
    payload = {key: value for key, value in document.items() if key not in ("_id", "checksum")}
    encoded = json_util.dumps(
        payload, json_options=CANONICAL_OPTIONS, sort_keys=True, separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def verify_document(document, revision_uuid, checksum):
    if (
        document is None
        or document.get("revision_uuid") != revision_uuid
        or document.get("status") != "PUBLISHED"
        or document.get("checksum") != checksum
        or document_checksum(document) != checksum
    ):
        raise DocumentUnavailable()
    return document


def registered_document(collection, registry_row):
    revision_uuid, mongo_id, checksum = registry_row
    return verify_document(
        collection.find_one({"_id": ObjectId(mongo_id)}), revision_uuid, checksum
    )
