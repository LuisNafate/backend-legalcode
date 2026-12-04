import json
import re
from datetime import UTC
from decimal import ROUND_HALF_UP, Decimal
from hashlib import sha256
from io import BytesIO
from urllib.parse import urlencode
from uuid import UUID, uuid5
from xml.sax.saxutils import escape

from bson import ObjectId
from django.core import signing
from django.db import connection, transaction
from django.http import FileResponse
from django.urls import reverse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from pymongo.errors import DuplicateKeyError, PyMongoError
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.services import IdentityServiceError, _reserve_or_replay
from legalcode.identity.sessions import LegalCodeSessionAuthentication

from .audit_defaults import initial_template
from .documents import DocumentUnavailable, document_checksum, mongo_database, registered_document

KINDS = ("WEB", "MOBILE", "BACKEND", "DATABASE")
STATUSES = ("COMPLIANT", "WARNING", "NON_COMPLIANT")
SCOPE = "audit.finish"
REPORT_SALT = "legalcode.audit.report.v1"
HISTORY = """
SELECT run.public_uuid, project.public_uuid, project.name, project.project_type,
       run.rcn_folio, run.global_status, run.compliance_score, run.completed_at
FROM audit_run AS run JOIN software_project AS project ON project.id=run.project_id
WHERE run.initiated_by=%s AND run.status='COMPLETED'
"""


def _template(cursor, kind, revision=None):
    mongo = mongo_database().audit_template_versions
    now = timezone.now().replace(tzinfo=None)
    selector = {
        "project_type": kind,
        "status": "PUBLISHED",
        "effective_from": {"$lte": now},
        "$or": [{"effective_to": {"$exists": False}}, {"effective_to": {"$gt": now}}],
    }
    if revision:
        selector["revision_uuid"] = revision
    candidates = (
        mongo.find(selector, {"revision_uuid": 1})
        .sort([("effective_from", -1), ("version", -1), ("_id", 1)])
        .limit(20)
    )
    for candidate in candidates:
        cursor.execute(
            """
            SELECT revision_uuid, mongo_document_id, checksum FROM document_revision_registry
            WHERE revision_uuid=%s AND status='PUBLISHED'
              AND mongo_collection='audit_template_versions'
            """,
            [candidate["revision_uuid"]],
        )
        registry = cursor.fetchone()
        if registry:
            template = registered_document(mongo, registry)
            if template["project_type"] != kind:
                raise DocumentUnavailable()
            return template
    if revision is None:
        return initial_template(cursor, mongo, kind)
    raise NotFound("No existe una plantilla vigente para esta tipología.")


def _public_template(template):
    revision = template["revision_uuid"]
    questions = template["questions"]
    qids = {
        question["id"]: str(uuid5(revision, f"question:{question['id']}")) for question in questions
    }
    return {
        "publicId": revision,
        "questions": [
            {
                "publicId": qids[question["id"]],
                "text": question["text"],
                "options": [
                    {
                        "publicId": str(uuid5(revision, f"{question['id']}:{option['id']}")),
                        "label": option["text"],
                    }
                    for option in question["options"]
                ],
                "showIf": [
                    {
                        "questionPublicId": qids[condition["question_id"]],
                        "optionPublicId": str(
                            uuid5(revision, f"{condition['question_id']}:{condition['option_id']}")
                        ),
                    }
                    for condition in question.get("show_if", [])
                ],
            }
            for question in questions
        ],
    }


def _grade(template, answered):
    public = _public_template(template)
    visible = {}
    answers = []
    findings = []
    used = set()
    for raw, question in zip(template["questions"], public["questions"], strict=True):
        if any(
            visible.get(rule["questionPublicId"]) != rule["optionPublicId"]
            for rule in question["showIf"]
        ):
            continue
        question_id = question["publicId"]
        choice = answered.get(question_id)
        for option, mapped in zip(raw["options"], question["options"], strict=True):
            if choice == mapped["publicId"]:
                visible[question_id] = choice
                used.add(question_id)
                answers.append(
                    {"question_id": raw["id"], "option_id": option["id"], "origin": "MANUAL"}
                )
                findings.append(
                    {
                        "question_id": raw["id"],
                        **{
                            key: option[key]
                            for key in (
                                "result_status",
                                "observation",
                                "recommendation",
                                "legal_basis",
                            )
                        },
                    }
                )
                break
        else:
            raise ValidationError("Responde todas las preguntas aplicables.")
    if set(answered) != used or not findings:
        raise ValidationError("El envío contiene preguntas no aplicables.")
    good, warning, bad = [
        sum(finding["result_status"] == value for finding in findings) for value in STATUSES
    ]
    score = (Decimal(100 * good) / len(findings)).quantize(Decimal("0.01"), ROUND_HALF_UP)
    summary = {
        "global_status": "NON_COMPLIANT" if bad else "WARNING" if warning else "COMPLIANT",
        "compliant_count": good,
        "warning_count": warning,
        "non_compliant_count": bad,
        "compliance_score": float(score),
    }
    return answers, findings, summary, score


def _public_run(row):
    return dict(
        zip(
            (
                "publicId",
                "projectPublicId",
                "projectName",
                "projectType",
                "folio",
                "status",
                "score",
                "completedAt",
            ),
            row,
            strict=True,
        )
    )


def _audit_result(cursor, owner_id, identifier):
    cursor.execute(HISTORY + " AND run.public_uuid=%s", [owner_id, identifier])
    row = cursor.fetchone()
    if row is None:
        raise NotFound()
    cursor.execute(
        """
        SELECT revision.revision_uuid, revision.mongo_document_id, revision.checksum
        FROM audit_run AS run JOIN document_revision_registry AS revision
          ON revision.revision_uuid=run.snapshot_revision_uuid
         AND revision.checksum=run.snapshot_checksum
        WHERE run.public_uuid=%s AND run.initiated_by=%s
          AND revision.mongo_collection='audit_run_snapshots'
        """,
        [identifier, owner_id],
    )
    registry = cursor.fetchone()
    if not registry:
        raise DocumentUnavailable()
    snapshot = registered_document(mongo_database().audit_run_snapshots, registry)
    if snapshot["run_uuid"] != identifier or snapshot["project_uuid"] != row[1]:
        raise DocumentUnavailable()
    citations = {
        item["source_uuid"] for finding in snapshot["findings"] for item in finding["legal_basis"]
    }
    cursor.execute(
        """
        SELECT public_uuid,revision,legal_code,article,official_url
        FROM legal_source WHERE public_uuid=ANY(%s)
        """,
        [list(citations)],
    )
    sources = {
        (source, revision): {"label": f"{code} · art. {article}", "url": url}
        for source, revision, code, article, url in cursor.fetchall()
    }
    return {
        **_public_run(row),
        "readmeSignals": snapshot.get("readme_evidence", {}).get("signals", []),
        "findings": [
            {
                "status": finding["result_status"],
                "observation": finding["observation"],
                "recommendation": finding["recommendation"],
                "sources": [
                    sources[(item["source_uuid"], item["revision"])]
                    for item in finding["legal_basis"]
                ],
            }
            for finding in snapshot["findings"]
        ],
    }


def _download_result(request, result):
    identifier = result["publicId"]
    payload = {"audit": str(identifier), "owner": str(request.user.public_uuid)}
    query = urlencode({"key": signing.dumps(payload, salt=REPORT_SALT)})
    return {**result, "downloadUrl": reverse("audit-report", args=[identifier]) + "?" + query}


def _finish_run(owner, key, data):
    data = dict(data)
    evidence = _readme_evidence(data.pop("readme", ""))
    if evidence:
        data["readme_evidence"] = evidence
    canonical = json.dumps(data, sort_keys=True, ensure_ascii=False, default=str).encode()
    identifier = uuid5(owner.public_uuid, f"audit:{key}")
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM user_account WHERE id=%s AND status='ACTIVE' FOR UPDATE", [owner.pk]
        )
        if cursor.fetchone() is None:
            raise NotFound()
        key_hash, replay = _reserve_or_replay(cursor, str(identifier), canonical, scope=SCOPE)
        if replay:
            return _audit_result(cursor, owner.pk, replay.account_uuid)
        cursor.execute("SELECT 1 FROM audit_run WHERE public_uuid=%s", [identifier])
        if cursor.fetchone():
            raise IdentityServiceError(
                "AUDIT_KEY_EXPIRED", "La auditoría ya está disponible en tu historial.", 409
            )
        template = _template(cursor, data["projectType"], data["templatePublicId"])
        answers, findings, summary, score = _grade(template, data["answers"])
        if data.get("projectPublicId"):
            cursor.execute(
                """
                SELECT id,public_uuid,name,coalesce(description,''),project_type
                FROM software_project WHERE public_uuid=%s AND owner_user_id=%s AND status='ACTIVE'
                """,
                [data["projectPublicId"], owner.pk],
            )
            project = cursor.fetchone()
            if not project:
                raise NotFound()
            if project[4] != data["projectType"]:
                raise ValidationError("La tipología no coincide con el proyecto.")
        else:
            cursor.execute(
                """
                INSERT INTO software_project(
                    public_uuid,owner_user_id,name,description,project_type)
                VALUES (%s,%s,%s,%s,%s)
                RETURNING id,public_uuid,name,coalesce(description,''),project_type
                """,
                [
                    uuid5(identifier, "project"),
                    owner.pk,
                    data["projectName"],
                    data.get("description", ""),
                    data["projectType"],
                ],
            )
            project = cursor.fetchone()

        moment = timezone.now().replace(microsecond=0)
        snapshots = mongo_database().audit_run_snapshots
        object_id = ObjectId(identifier.hex[:24])
        previous = snapshots.find_one({"_id": object_id}, {"completed_at": 1})
        if previous:
            moment = previous["completed_at"].replace(tzinfo=UTC)
        revision = uuid5(identifier, "snapshot")
        snapshot = {
            "_id": object_id,
            "revision_uuid": revision,
            "revision": 1,
            "schema_version": 1,
            "status": "PUBLISHED",
            "created_at": moment,
            "published_at": moment,
            "run_uuid": identifier,
            "project_uuid": project[1],
            "owner_user_uuid": owner.public_uuid,
            "template_uuid": template["template_uuid"],
            "template_version": template["version"],
            "project_snapshot": {
                "name": project[2],
                "description": project[3],
                "project_type": project[4],
            },
            "answers": answers,
            "findings": findings,
            "summary": summary,
            "completed_at": moment,
        }
        if evidence:
            snapshot["readme_evidence"] = evidence
        checksum = snapshot["checksum"] = document_checksum(snapshot)
        try:
            snapshots.insert_one(snapshot)
        except DuplicateKeyError:
            registered_document(snapshots, (revision, str(object_id), checksum))
        cursor.execute(
            """
            INSERT INTO document_revision_registry(revision_uuid,entity_uuid,entity_type,
                mongo_collection,mongo_document_id,revision_no,schema_version,checksum,status)
            VALUES (%s,%s,'AUDIT_SNAPSHOT','audit_run_snapshots',%s,1,1,%s,'PUBLISHED')
            """,
            [revision, identifier, str(object_id), checksum],
        )
        cursor.execute("SELECT nextval('audit_folio_seq')")
        folio = f"RCN-{moment.year}-{cursor.fetchone()[0]:06d}"
        cursor.execute(
            """
            INSERT INTO audit_run(public_uuid,rcn_folio,project_id,initiated_by,
                template_revision_uuid,snapshot_revision_uuid,snapshot_checksum,status,
                global_status,compliance_score,compliant_count,warning_count,non_compliant_count,
                started_at,completed_at,readme_sha256,prefill_extractor,extractor_version)
            VALUES (%s,%s,%s,%s,%s,%s,%s,'COMPLETED',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """,
            [
                identifier,
                folio,
                project[0],
                owner.pk,
                template["revision_uuid"],
                revision,
                checksum,
                summary["global_status"],
                score,
                summary["compliant_count"],
                summary["warning_count"],
                summary["non_compliant_count"],
                moment,
                moment,
                evidence["sha256"] if evidence else None,
                "RULES" if evidence else "NONE",
                evidence["extractor_version"] if evidence else None,
            ],
        )
        cursor.execute(
            """
            UPDATE idempotency_record SET status='COMPLETED', resource_public_uuid=%s,
                http_status=201 WHERE scope=%s AND key_hash=%s
            """,
            [identifier, SCOPE, key_hash],
        )
        return _audit_result(cursor, owner.pk, identifier)


def _readme_evidence(readme):
    if not readme.strip():
        return None
    patterns = {
        "LICENSE_SECTION": r"^#{1,6}\s+(?:licen[cs]e|licencia)\b",
        "PRIVACY_SECTION": r"^#{1,6}\s+(?:privacy|privacidad|aviso de privacidad)\b",
        "SECURITY_SECTION": r"^#{1,6}\s+(?:security|seguridad)\b",
        "HTTPS_LINK": r"\bhttps://[^\s)>]+",
    }
    return {
        "sha256": sha256(readme.encode()).hexdigest(),
        "extractor_version": "1",
        "signals": [
            name for name, rule in patterns.items() if re.search(rule, readme, re.I | re.M)
        ],
    }


class AuditSerializer(serializers.Serializer):
    projectPublicId = serializers.UUIDField(required=False)
    projectName = serializers.CharField(max_length=120, required=False)
    description = serializers.CharField(max_length=500, required=False, allow_blank=True)
    projectType = serializers.ChoiceField(choices=KINDS)
    templatePublicId = serializers.UUIDField()
    answers = serializers.DictField(child=serializers.CharField(max_length=36))
    readme = serializers.CharField(max_length=20000, required=False, allow_blank=True,
                                   trim_whitespace=False)

    def validate(self, data):
        if not data.get("projectPublicId") and not data.get("projectName"):
            raise ValidationError("Indica el nombre del proyecto.")
        if not 1 <= len(data["answers"]) <= 200:
            raise ValidationError("El número de respuestas no es válido.")
        return data


class AuditView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    def handle_exception(self, exc):
        if isinstance(exc, (DocumentUnavailable, PyMongoError, KeyError)):
            return Response({"detail": "El auditor documental no está disponible."}, status=503)
        if isinstance(exc, IdentityServiceError):
            return Response({"code": exc.code, "detail": exc.detail}, status=exc.http_status)
        return super().handle_exception(exc)


class AuditTemplateView(AuditView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, kind):
        if kind not in KINDS:
            raise NotFound()
        with connection.cursor() as cursor:
            return Response(_public_template(_template(cursor, kind)))


class AuditRunsView(AuditView):
    @extend_schema(operation_id="listAuditRuns", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute(
                HISTORY + " ORDER BY run.completed_at DESC, run.id DESC LIMIT 100",
                [request.user.pk],
            )
            return Response([_public_run(row) for row in cursor.fetchall()])

    @extend_schema(request=AuditSerializer, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        try:
            key = UUID(request.headers.get("Idempotency-Key", ""))
        except ValueError as exc:
            raise ValidationError({"Idempotency-Key": "Se requiere un UUID."}) from exc
        values = AuditSerializer(data=request.data)
        values.is_valid(raise_exception=True)
        result = _finish_run(request.user, key, values.validated_data)
        return Response(_download_result(request, result), status=201)


class AuditDetailView(AuditView):
    @extend_schema(operation_id="getAuditRun", responses=OpenApiTypes.OBJECT)
    def get(self, request, audit_uuid):
        with connection.cursor() as cursor:
            result = _audit_result(cursor, request.user.pk, audit_uuid)
            return Response(_download_result(request, result))


class AuditReportView(AuditView):
    @extend_schema(responses={(200, "application/pdf"): OpenApiTypes.BINARY})
    def get(self, request, audit_uuid):
        try:
            payload = signing.loads(
                request.query_params.get("key", ""), salt=REPORT_SALT, max_age=300
            )
        except signing.BadSignature as exc:
            raise NotFound() from exc
        if payload != {"audit": str(audit_uuid), "owner": str(request.user.public_uuid)}:
            raise NotFound()
        with connection.cursor() as cursor:
            result = _audit_result(cursor, request.user.pk, audit_uuid)
        styles = getSampleStyleSheet()
        body = [
            Paragraph("LegalCode · Reporte normativo", styles["Title"]),
            Paragraph(escape(result["projectName"]), styles["Heading1"]),
            Paragraph(
                f"{result['folio']} · {result['projectType']} · {result['completedAt']:%d/%m/%Y}",
                styles["BodyText"],
            ),
            Paragraph(f"{result['status']} · {result['score']}%", styles["BodyText"]),
            Spacer(1, 12),
        ]
        for finding in result["findings"]:
            body.extend(
                [
                    Paragraph(escape(finding["observation"]), styles["Heading3"]),
                    Paragraph(escape(finding["recommendation"]), styles["BodyText"]),
                    Paragraph(
                        escape(", ".join(source["label"] for source in finding["sources"])),
                        styles["BodyText"],
                    ),
                ]
            )
        stream = BytesIO()
        SimpleDocTemplate(stream, title=result["folio"]).build(body)
        stream.seek(0)
        return FileResponse(
            stream,
            content_type="application/pdf",
            as_attachment=True,
            filename=f"{result['folio']}.pdf",
            headers={"Cache-Control": "private, no-store"},
        )
