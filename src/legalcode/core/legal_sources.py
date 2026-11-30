"""Validación del archivo de fuentes legales aprobadas (sin acceso a la base de datos).

Cada fila se valida contra lo que exige la tabla legal_source. El UUID público se deriva del
código y el artículo para que repetir la carga reutilice la misma fuente, y el checksum se
calcula sobre el contenido canónico de la fila: cualquier cambio exige una revisión nueva.
"""

import hashlib
import json
import re
import uuid
from dataclasses import dataclass
from datetime import date
from urllib.parse import urlsplit

SOURCE_NAMESPACE = uuid.UUID("6f0d7f8e-6a3c-4c64-9d25-1f5d3a0b7c21")
REQUIRED = (
    "legalCode", "article", "didacticSummary", "officialUrl", "retrievedAt", "effectiveFrom",
)
OPTIONAL = ("officialExcerpt", "effectiveTo", "revision", "publicId")
PLACEHOLDER = re.compile(r"<[^<>]+>")


@dataclass(frozen=True)
class SourceRow:
    number: int
    public_uuid: uuid.UUID
    revision: int
    legal_code: str
    article: str
    didactic_summary: str
    official_excerpt: str | None
    official_url: str
    retrieved_at: date
    effective_from: date
    effective_to: date | None
    checksum: str

    @property
    def label(self):
        return f"Fila {self.number} ({self.legal_code} · {self.article})"


def stable_public_uuid(legal_code, article):
    key = f"legalcode:legal-source:{legal_code.upper()}:{' '.join(article.split()).casefold()}"
    return uuid.uuid5(SOURCE_NAMESPACE, key)


def content_checksum(values):
    canonical = json.dumps(values, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _text(item, field, errors, *, required=True, max_length=None):
    value = item.get(field)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            errors.append(f"{field}: es obligatorio")
        return None
    if not isinstance(value, str):
        errors.append(f"{field}: debe ser texto")
        return None
    value = value.strip()
    marker = PLACEHOLDER.search(value)
    if marker:
        errors.append(f"{field}: sustituye el texto de la plantilla ({marker.group(0)})")
    if max_length and len(value) > max_length:
        errors.append(f"{field}: admite hasta {max_length} caracteres (tiene {len(value)})")
    return value


def _date(item, field, errors, *, required=True):
    value = item.get(field)
    if value in (None, ""):
        if required:
            errors.append(f"{field}: es obligatorio (AAAA-MM-DD)")
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        errors.append(f"{field}: usa una fecha AAAA-MM-DD (recibido {value!r})")
        return None


def parse_sources(content):
    """Devuelve (filas válidas, errores). Si hay errores, no debe escribirse ninguna fila."""
    try:
        data = json.loads(content)
    except json.JSONDecodeError as error:
        return [], [f"El archivo no es JSON válido: {error.msg} (línea {error.lineno})"]
    if not isinstance(data, list) or not data:
        return [], ["El archivo debe contener una lista JSON con al menos una fuente."]

    rows, errors, seen, seen_ids = [], [], {}, {}
    for number, item in enumerate(data, start=1):
        if not isinstance(item, dict):
            errors.append(f"Fila {number}: debe ser un objeto JSON")
            continue
        problems = []
        unknown = sorted(set(item) - set(REQUIRED) - set(OPTIONAL))
        if unknown:
            problems.append(f"campos desconocidos: {', '.join(unknown)}")
        code = (_text(item, "legalCode", problems, max_length=12) or "").upper()
        article = _text(item, "article", problems, max_length=80)
        summary = _text(item, "didacticSummary", problems, max_length=4000)
        excerpt = _text(item, "officialExcerpt", problems, required=False, max_length=1000)
        url = _text(item, "officialUrl", problems, max_length=2000)
        if url:
            try:
                parts = urlsplit(url)
                valid_url = parts.scheme in {"http", "https"} and bool(parts.hostname)
            except ValueError:
                valid_url = False
            if not valid_url:
                problems.append("officialUrl: usa una URL http(s) completa")
        retrieved = _date(item, "retrievedAt", problems)
        start = _date(item, "effectiveFrom", problems)
        end = _date(item, "effectiveTo", problems, required=False)
        if start and end and end < start:
            problems.append("effectiveTo: no puede ser anterior a effectiveFrom")
        if retrieved and retrieved > date.today():
            problems.append("retrievedAt: no puede ser una fecha futura")
        revision = item.get("revision", 1)
        if not isinstance(revision, int) or isinstance(revision, bool) or revision < 1:
            problems.append("revision: debe ser un entero mayor o igual a 1")
        public_uuid = None
        if item.get("publicId") not in (None, ""):
            try:
                public_uuid = uuid.UUID(str(item["publicId"]))
            except ValueError:
                problems.append("publicId: debe ser un UUID")

        label = f"Fila {number} ({code or '?'} · {article or '?'})"
        if code and article:
            key = (code, " ".join(article.split()).casefold())
            if key in seen:
                problems.append(f"el artículo ya aparece en la fila {seen[key]}")
            seen.setdefault(key, number)
        identity = public_uuid or (stable_public_uuid(code, article) if code and article else None)
        if identity:
            first = seen_ids.setdefault((identity, revision), number)
            if first != number:
                problems.append(f"el publicId y la revisión ya aparecen en la fila {first}")
        if problems:
            errors.extend(f"{label}: {problem}" for problem in problems)
            continue

        values = {
            "legalCode": code, "article": article, "didacticSummary": summary,
            "officialExcerpt": excerpt, "officialUrl": url, "retrievedAt": retrieved.isoformat(),
            "effectiveFrom": start.isoformat(), "effectiveTo": end.isoformat() if end else None,
        }
        rows.append(SourceRow(
            number=number,
            public_uuid=public_uuid or stable_public_uuid(code, article),
            revision=revision,
            legal_code=code,
            article=article,
            didactic_summary=summary,
            official_excerpt=excerpt,
            official_url=url,
            retrieved_at=retrieved,
            effective_from=start,
            effective_to=end,
            checksum=content_checksum(values),
        ))
    return rows, errors
