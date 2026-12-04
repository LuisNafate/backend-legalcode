"""Plantillas iniciales del auditor basadas en la fuente publicada de seguridad de datos."""
from datetime import UTC, datetime
from uuid import NAMESPACE_URL, uuid5

from bson import ObjectId
from django.db import transaction
from pymongo.errors import DuplicateKeyError
from rest_framework.exceptions import NotFound

from .documents import document_checksum, registered_document


# Cada par define el control evaluado y una acción concreta para atenderlo.
CONTROLS = {
    "WEB": (
        ("¿Se limita quién puede consultar los datos enviados por formularios?", "Revisa los permisos de acceso a los formularios y sus resultados."),
        ("¿Se protege la transmisión de datos personales del sitio?", "Comprueba el uso de HTTPS en los formularios y sus destinos."),
    ),
    "MOBILE": (
        ("¿La aplicación protege los datos personales que conserva en el dispositivo?", "Revisa cómo se almacenan los datos locales y quién puede leerlos."),
        ("¿Se revisa qué datos personales aparecen en los registros de diagnóstico?", "Excluye datos personales innecesarios de los registros de la aplicación."),
    ),
    "BACKEND": (
        ("¿La API comprueba los permisos antes de entregar datos personales?", "Revisa los permisos por operación y por recurso."),
        ("¿Se limita el acceso a los registros del servidor que contienen datos personales?", "Revisa quién puede consultar y exportar esos registros."),
    ),
    "DATABASE": (
        ("¿Cada cuenta de la base tiene permisos acordes con su función?", "Revisa los permisos de lectura y escritura de cada rol."),
        ("¿Se protege el acceso a las copias de seguridad con datos personales?", "Revisa los permisos y la protección de las copias de seguridad."),
    ),
}


def initial_template(cursor, mongo, kind):
    entity = uuid5(NAMESPACE_URL, f"https://legalcode.online/audit/templates/{kind}")
    revision = uuid5(entity, "v1")
    with transaction.atomic():
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [entity.int % (2**63)])
        cursor.execute("""
            SELECT revision_uuid, mongo_document_id, checksum, status
            FROM document_revision_registry WHERE revision_uuid=%s
        """, [revision])
        existing = cursor.fetchone()
        if existing:
            if existing[3] != "PUBLISHED":
                raise NotFound("La plantilla inicial ya no está publicada.")
            return registered_document(mongo, existing[:3])

        cursor.execute("""
            SELECT id, public_uuid, revision FROM legal_source
            WHERE legal_code='LFPDPPP' AND article=%s AND status='PUBLISHED'
            AND effective_from <= CURRENT_DATE AND (effective_to IS NULL OR effective_to > CURRENT_DATE)
            ORDER BY revision DESC LIMIT 1
        """, ["Artículo 18"])
        source = cursor.fetchone()
        if not source:
            raise NotFound("Publica la fuente LFPDPPP, artículo 18, para habilitar esta plantilla.")
        basis = [{"source_uuid": source[1], "revision": source[2], "is_primary": True}]
        questions = []
        for index, (question, action) in enumerate(CONTROLS[kind], 1):
            options = [
                {"id": key, "text": label, "result_status": status,
                 "observation": observation, "recommendation": recommendation, "legal_basis": basis}
                for key, label, status, observation, recommendation in (
                    ("yes", "Sí, con evidencia", "COMPLIANT", "Se declara evidencia del control.", "Conserva y revisa la evidencia periódicamente."),
                    ("partial", "Parcialmente o sin evidencia", "WARNING", "Falta documentar o completar el control.", action),
                    ("no", "No", "NON_COMPLIANT", "El control se reporta como ausente.", action),
                )
            ]
            questions.append({"id": f"control{index}", "position": index, "text": question, "options": options})
        oid = ObjectId(revision.hex[:24])
        moment = datetime.now(UTC)
        moment = moment.replace(microsecond=moment.microsecond // 1000 * 1000)
        document = {"_id": oid, "revision_uuid": revision, "revision": 1, "schema_version": 1,
                    "template_uuid": entity, "version": 1, "status": "PUBLISHED",
                    "created_at": moment, "published_at": moment, "effective_from": moment,
                    "project_type": kind, "legal_basis": basis, "questions": questions}
        document["checksum"] = document_checksum(document)
        try:
            mongo.insert_one(document)
        except DuplicateKeyError:
            # Recuperar una publicación interrumpida entre MongoDB y PostgreSQL.
            from .documents import verify_document
            saved = mongo.find_one({"_id": oid, "template_uuid": entity, "project_type": kind})
            if not saved:
                raise
            document = verify_document(saved, revision, saved["checksum"])
            reference = document["legal_basis"][0]
            cursor.execute("SELECT id FROM legal_source WHERE public_uuid=%s AND revision=%s",
                           [reference["source_uuid"], reference["revision"]])
            source = cursor.fetchone()
            if not source:
                raise NotFound("La fuente de la plantilla inicial no está disponible.")
        cursor.execute("""
            INSERT INTO document_revision_registry(revision_uuid,entity_uuid,entity_type,mongo_collection,
                mongo_document_id,revision_no,schema_version,checksum)
            VALUES (%s,%s,'AUDIT_TEMPLATE','audit_template_versions',%s,1,1,%s)
        """, [revision, entity, str(oid), document["checksum"]])
        cursor.execute("INSERT INTO revision_legal_basis VALUES (%s,%s,true)", [revision, source[0]])
        cursor.execute("UPDATE document_revision_registry SET status='PUBLISHED' WHERE revision_uuid=%s", [revision])
        return document
