import hashlib
from base64 import b64encode
from io import BytesIO
from urllib.parse import urlencode
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core import signing
from django.core.files.base import ContentFile
from django.core.files.storage import storages
from django.db import connection, transaction
from django.http import FileResponse
from django.shortcuts import render
from django.urls import reverse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from reportlab.graphics import renderPDF, renderSVG
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication

SALT = "legalcode.certificate.pdf.v1"
def certificate_query(*, include_pdf=False):
    pdf_column = ", file.certificate_pdf_bytes" if include_pdf else ""
    return f"""
SELECT certificate.id, certificate.folio, certificate.status, certificate.holder_name,
       certificate.course_title, course.code, version.public_uuid, certificate.version_no,
       certificate.issued_at, file.storage_key, file.sha256{pdf_column}
FROM certificate JOIN course_version AS version ON version.id = certificate.course_version_id
JOIN course ON course.id = version.course_id
LEFT JOIN generated_document AS file
    ON file.id = certificate.generated_document_id AND file.deleted_at IS NULL
   AND file.owner_user_id = certificate.user_id AND file.kind = 'CERTIFICATE'
"""


def certificate_pdf(*, holder, title, version, folio, issued_at, verification_url):
    stream = BytesIO()
    width, height = landscape(A4)
    pdf = canvas.Canvas(stream, pagesize=(width, height), invariant=True)
    pdf.setTitle(f"Constancia LegalCode {folio}")
    pdf.setStrokeColor(HexColor("#087744"))
    pdf.setLineWidth(3)
    pdf.roundRect(30, 30, width - 60, height - 60, 12)
    pdf.setFillColor(HexColor("#087744"))
    pdf.setFont("Helvetica-Bold", 25)
    pdf.drawCentredString(width / 2, height - 102, "</> LegalCode")
    pdf.setFillColor(HexColor("#0D1511"))
    pdf.setFont("Helvetica-Bold", 32)
    pdf.drawCentredString(width / 2, height - 163, "Constancia de maestría")
    for y, value, font, size in (
        (height - 215, "Se otorga a", "Helvetica", 15),
        (height - 263, holder, "Helvetica-Bold", 28),
        (height - 308, "Por aprobar la ruta y el examen final de", "Helvetica", 15),
        (height - 350, title, "Helvetica-Bold", 24),
        (height - 388, f"Versión {version} · {issued_at:%d/%m/%Y}", "Helvetica", 15),
    ):
        while size > 10 and pdf.stringWidth(value, font, size) > width - 130:
            size -= 1
        pdf.setFont(font, size)
        pdf.drawCentredString(width / 2, y, value)
    code = QrCodeWidget(verification_url, barWidth=64, barHeight=64)
    drawing = Drawing(64, 64)
    drawing.add(code)
    renderPDF.draw(drawing, pdf, width - 116, 52)
    pdf.setFont("Helvetica", 12)
    pdf.drawString(55, 66, folio)
    pdf.showPage()
    pdf.save()
    return stream.getvalue()


def verification_url(identifier):
    origin = settings.LEGALCODE_FRONTEND_ORIGIN.rstrip("/")
    return origin + reverse("certificate-verification", args=[identifier])


def verification_qr(identifier):
    size = 128
    drawing = Drawing(size, size)
    drawing.add(QrCodeWidget(verification_url(identifier), barWidth=size, barHeight=size))
    svg = renderSVG.drawToString(drawing)
    return "data:image/svg+xml;base64," + b64encode(svg.encode("utf-8")).decode("ascii")


MONTHS = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)
VERIFICATION_STATES = {
    "VALID": {
        "tone": "valid",
        "title": "Constancia válida",
        "detail": "Esta constancia fue emitida por LegalCode.",
    },
    "REPLACED": {
        "tone": "replaced",
        "title": "Constancia reemplazada",
        "detail": "LegalCode emitió una constancia nueva para este curso. "
                  "Pide a la persona titular la constancia vigente.",
    },
    "UNAVAILABLE": {
        "tone": "unavailable",
        "title": "Constancia no disponible",
        "detail": "LegalCode retiró los datos de esta constancia.",
    },
}
MISSING_STATE = {
    "tone": "unavailable",
    "title": "No encontramos esta constancia",
    "detail": "El enlace no corresponde a ninguna constancia emitida por LegalCode.",
}
VERIFICATION_TEMPLATE = "core/certificate_verification.html"


def issued_on(value):
    local = value.astimezone(ZoneInfo("America/Mexico_City"))
    return f"{local.day} de {MONTHS[local.month - 1]} de {local.year}"


def wants_html(request):
    return "text/html" in request.headers.get("Accept", "")


def issue_certificate(owner, version_uuid):
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute(
            "SELECT full_name FROM user_account WHERE id=%s AND status='ACTIVE' FOR UPDATE", [owner]
        )
        account = cursor.fetchone()
        if account is None:
            return None
        cursor.execute(
            certificate_query() + " WHERE certificate.user_id=%s AND version.public_uuid=%s "
            "ORDER BY (certificate.status='VALID') DESC, certificate.issued_at DESC LIMIT 1",
            [owner, version_uuid],
        )
        existing = cursor.fetchone()
        if existing:
            return existing if existing[2] == "VALID" and existing[9] else None
        cursor.execute(
            """
            SELECT version.id, attempt.id, progress.course_score, course.title, version.version_no
            FROM course_version AS version JOIN course ON course.id=version.course_id
            JOIN course_progress AS progress ON progress.course_version_id=version.id
            JOIN learning_attempt AS attempt ON attempt.course_version_id=version.id
                                            AND attempt.user_id=progress.user_id
            WHERE version.public_uuid=%s AND progress.user_id=%s
              AND progress.mastery_status='PASSED'
              AND attempt.kind='MASTERY' AND attempt.status='PASSED'
            ORDER BY attempt.score DESC, attempt.finished_at ASC, attempt.id ASC LIMIT 1
            """,
            [version_uuid, owner],
        )
        eligible = cursor.fetchone()
        if eligible is None:
            return None
        version_id, attempt_id, score, title, version = eligible
        identifier = uuid4()
        issued = timezone.now()
        local_issued = issued.astimezone(ZoneInfo("America/Mexico_City"))
        cursor.execute("SELECT nextval('certificate_folio_seq')")
        folio = f"LC-{local_issued.year}-{cursor.fetchone()[0]:06d}"
        document = certificate_pdf(
            holder=account[0],
            title=title,
            version=version,
            folio=folio,
            issued_at=local_issued,
            verification_url=verification_url(identifier),
        )
        checksum = hashlib.sha256(document).hexdigest()
        path = f"certificates/{identifier}.pdf"
        pdf_bytes = document
        if settings.STORAGES["private"]["BACKEND"] != "django.core.files.storage.FileSystemStorage":
            path = storages["private"].save(path, ContentFile(document))
            pdf_bytes = None
        cursor.execute(
            """
            INSERT INTO generated_document(public_uuid,kind,storage_key,sha256,mime_type,
                                           owner_user_id,certificate_pdf_bytes)
            VALUES(%s,'CERTIFICATE',%s,%s,'application/pdf',%s,%s) RETURNING id
            """,
            [uuid4(), path, checksum, owner, pdf_bytes],
        )
        (file_id,) = cursor.fetchone()
        cursor.execute(
            """
            INSERT INTO certificate(id,folio,user_id,course_version_id,mastery_attempt_id,
                                    holder_name,course_title,version_no,score,issued_at,
                                    generated_document_id)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """,
            [
                identifier,
                folio,
                owner,
                version_id,
                attempt_id,
                account[0],
                title,
                version,
                score,
                issued,
                file_id,
            ],
        )
        cursor.execute(certificate_query() + " WHERE certificate.id=%s", [identifier])
        return cursor.fetchone()


class CertificateIssueView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(
        request=None,
        responses={200: OpenApiTypes.OBJECT, 204: None},
        parameters=[
            OpenApiParameter("Idempotency-Key", OpenApiTypes.UUID, "header", required=True)
        ],
    )
    def post(self, request, version_uuid):
        if request.headers.get("Idempotency-Key", "").lower() != str(version_uuid):
            raise ValidationError({"Idempotency-Key": "Usa el UUID de la versión."})
        try:
            certificate = issue_certificate(request.user.pk, version_uuid)
        except OSError:
            return Response({"detail": "No pudimos guardar la constancia."}, status=503)
        if certificate is None:
            return Response(status=204)
        identifier, folio, status, holder, title, code, version, number, issued, *_ = certificate
        signature = signing.dumps(
            {"certificate": str(identifier), "owner": str(request.user.public_uuid)}, salt=SALT
        )
        download = (
            reverse("certificate-pdf", args=[identifier]) + "?" + urlencode({"key": signature})
        )
        return Response(
            {
                "publicId": identifier,
                "folio": folio,
                "status": status,
                "holderName": holder,
                "courseTitle": title,
                "legalCode": code,
                "courseVersionPublicId": version,
                "courseVersionNumber": number,
                "issuedAt": issued,
                "downloadUrl": download,
                "verificationQr": verification_qr(identifier),
            },
            headers={"Cache-Control": "no-store"},
        )


class CertificatePdfView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(
        responses={(200, "application/pdf"): OpenApiTypes.BINARY, 404: None},
        parameters=[OpenApiParameter("key", str, "query", required=True)],
    )
    def get(self, request, certificate_uuid):
        try:
            payload = signing.loads(request.query_params.get("key", ""), salt=SALT, max_age=300)
        except signing.BadSignature as exc:
            raise NotFound() from exc
        if payload != {
            "certificate": str(certificate_uuid),
            "owner": str(request.user.public_uuid),
        }:
            raise NotFound()
        with connection.cursor() as cursor:
            cursor.execute(
                certificate_query(include_pdf=True)
                + " WHERE certificate.id=%s AND certificate.user_id=%s "
                "AND certificate.status='VALID' ",
                [certificate_uuid, request.user.pk],
            )
            certificate = cursor.fetchone()
        if certificate is None or certificate[9] is None:
            raise NotFound()
        if certificate[11] is not None:
            document = bytes(certificate[11])
        else:
            try:
                with storages["private"].open(certificate[9], "rb") as stored:
                    document = stored.read()
            except FileNotFoundError:
                document = certificate_pdf(
                    holder=certificate[3],
                    title=certificate[4],
                    version=certificate[7],
                    folio=certificate[1],
                    issued_at=certificate[8].astimezone(ZoneInfo("America/Mexico_City")),
                    verification_url=verification_url(certificate[0]),
                )
            except OSError:
                return Response({"detail": "La constancia no est\u00e1 disponible."}, status=503)
        if hashlib.sha256(document).hexdigest() != certificate[10]:
            return Response({"detail": "La constancia no está disponible."}, status=503)
        if certificate[11] is None and settings.STORAGES["private"]["BACKEND"] == (
            "django.core.files.storage.FileSystemStorage"
        ):
            with connection.cursor() as cursor:
                cursor.execute(
                    "UPDATE generated_document SET certificate_pdf_bytes=%s "
                    "WHERE storage_key=%s AND owner_user_id=%s AND deleted_at IS NULL "
                    "AND certificate_pdf_bytes IS NULL AND sha256=%s",
                    [document, certificate[9], request.user.pk, certificate[10]],
                )
        return FileResponse(
            BytesIO(document),
            content_type="application/pdf",
            as_attachment=True,
            filename=f"{certificate[1]}.pdf",
            headers={"Cache-Control": "private, no-store"},
        )


class CertificateVerificationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(responses={200: OpenApiTypes.OBJECT, 404: None})
    def get(self, request, certificate_uuid):
        with connection.cursor() as cursor:
            cursor.execute(certificate_query() + " WHERE certificate.id=%s", [certificate_uuid])
            certificate = cursor.fetchone()
        browser = wants_html(request)
        if certificate is None:
            if browser:
                return render(request, VERIFICATION_TEMPLATE, {"state": MISSING_STATE}, status=404)
            raise NotFound()
        if browser:
            return render(
                request,
                VERIFICATION_TEMPLATE,
                {
                    "state": VERIFICATION_STATES.get(certificate[2], MISSING_STATE),
                    "folio": certificate[1],
                    "course_title": certificate[4],
                    "version_no": certificate[7],
                    "issued_on": issued_on(certificate[8]),
                },
            )
        return Response(
            {
                "folio": certificate[1],
                "status": certificate[2],
                "courseTitle": certificate[4],
                "courseVersionNumber": certificate[7],
                "issuedAt": certificate[8],
            }
        )
