"""Carga las fuentes legales aprobadas desde un archivo JSON.

Uso: python src/manage.py load_legal_sources fuentes.json --uploaded-by admin@dominio.mx [--dry-run]

- Valida todas las filas y, si alguna falla, informa cuáles y no escribe nada.
- Repetir el mismo archivo no duplica: las fuentes idénticas ya cargadas se omiten.
- Una fuente publicada es inmutable. Para corregirla, usa la revisión siguiente: la anterior
  pasa a SUPERSEDED en la misma transacción.
- Cada carga con cambios queda registrada en import_batch (LEGAL_SOURCE, APPLIED) a nombre de
  la cuenta administradora indicada.
"""

import hashlib
import uuid
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from legalcode.core.legal_sources import parse_sources

LOCK = (73419, 2)


def _uploader(cursor, email):
    cursor.execute(
        """
        SELECT user_account.id FROM user_account
        JOIN user_role ON user_role.user_id = user_account.id
        JOIN role ON role.id = user_role.role_id
        WHERE user_account.email = %s AND user_account.status = 'ACTIVE' AND role.code = 'ADMIN'
        """,
        [email.strip().casefold()],
    )
    row = cursor.fetchone()
    if row is None:
        raise CommandError(
            "--uploaded-by debe ser el correo de una cuenta ACTIVE con el rol ADMIN "
            "(ver docs/admin-provisioning.md)."
        )
    return row[0]


def _plan(cursor, rows):
    """Clasifica las filas en nuevas, sin cambios y revisiones a sustituir, o devuelve errores."""
    cursor.execute("SELECT code FROM legal_code")
    codes = {row[0] for row in cursor.fetchall()}
    new, unchanged, superseded, errors = [], [], [], []
    for row in rows:
        if row.legal_code not in codes:
            valid = ", ".join(sorted(codes))
            errors.append(f"{row.label}: legalCode no existe; usa uno de {valid}")
            continue
        cursor.execute(
            "SELECT checksum FROM legal_source WHERE public_uuid = %s AND revision = %s",
            [row.public_uuid, row.revision],
        )
        same = cursor.fetchone()
        if same is not None:
            if same[0] == row.checksum:
                unchanged.append(row)
            else:
                errors.append(
                    f"{row.label}: la revisión {row.revision} ya está cargada con otro contenido; "
                    f"las fuentes publicadas son inmutables, usa revision {row.revision + 1}"
                )
            continue
        cursor.execute(
            """
            SELECT id, public_uuid, revision FROM legal_source
            WHERE legal_code = %s AND article = %s AND status = 'PUBLISHED'
            """,
            [row.legal_code, row.article],
        )
        current = cursor.fetchone()
        if current is None:
            new.append(row)
        elif current[1] != row.public_uuid:
            errors.append(
                f"{row.label}: ya hay otra fuente publicada para ese artículo ({current[1]}); "
                "usa su publicId para publicar una revisión nueva"
            )
        elif current[2] > row.revision:
            errors.append(
                f"{row.label}: ya está publicada la revisión {current[2]}, mayor que esta"
            )
        else:
            new.append(row)
            superseded.append(current[0])
    return new, unchanged, superseded, errors


class Command(BaseCommand):
    help = "Carga o actualiza las fuentes legales aprobadas desde un archivo JSON."

    def add_arguments(self, parser):
        parser.add_argument("path", help="Archivo JSON con la lista de fuentes.")
        parser.add_argument(
            "--uploaded-by", required=True,
            help="Correo de la cuenta ADMIN responsable de la carga.",
        )
        parser.add_argument(
            "--dry-run", action="store_true", help="Valida y muestra el resultado sin escribir."
        )

    def handle(self, *args, **options):
        path = Path(options["path"])
        try:
            raw = path.read_bytes()
            content = raw.decode("utf-8-sig")
        except (OSError, UnicodeDecodeError) as error:
            raise CommandError(f"No se pudo leer {path}: {error}") from error

        rows, errors = parse_sources(content)
        if errors:
            raise CommandError(self._report(errors))

        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s, %s)", list(LOCK))
            uploader = _uploader(cursor, options["uploaded_by"])
            new, unchanged, superseded, errors = _plan(cursor, rows)
            if errors:
                raise CommandError(self._report(errors))
            summary = (
                f"{len(new)} nuevas, {len(unchanged)} sin cambios, "
                f"{len(superseded)} revisiones anteriores sustituidas"
            )
            if options["dry_run"] or not new:
                transaction.set_rollback(True)
                prefix = "Simulación sin escribir" if options["dry_run"] else "Sin cambios"
                self.stdout.write(f"{prefix}: {summary}.")
                return

            batch_uuid = uuid.uuid4()
            cursor.execute(
                """
                INSERT INTO import_batch(public_uuid, content_type, format, file_name,
                    file_sha256, total_rows, uploaded_by)
                VALUES (%s, 'LEGAL_SOURCE', 'JSON', %s, %s, %s, %s) RETURNING id
                """,
                [batch_uuid, path.name[:255], hashlib.sha256(raw).hexdigest(), len(rows), uploader],
            )
            batch_id = cursor.fetchone()[0]
            for source_id in superseded:
                cursor.execute(
                    "UPDATE legal_source SET status = 'SUPERSEDED' WHERE id = %s", [source_id]
                )
            for row in new:
                cursor.execute(
                    """
                    INSERT INTO legal_source(public_uuid, revision, legal_code, article,
                        didactic_summary, official_excerpt, official_url, retrieved_at, checksum,
                        effective_from, effective_to, status, import_batch_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'PUBLISHED', %s)
                    """,
                    [row.public_uuid, row.revision, row.legal_code, row.article,
                     row.didactic_summary, row.official_excerpt, row.official_url,
                     row.retrieved_at, row.checksum, row.effective_from, row.effective_to,
                     batch_id],
                )
            cursor.execute(
                "UPDATE import_batch SET status = 'APPLIED', finished_at = now() WHERE id = %s",
                [batch_id],
            )
        self.stdout.write(self.style.SUCCESS(f"Fuentes cargadas: {summary}. Lote {batch_uuid}."))
        for row in new:
            self.stdout.write(f"  {row.legal_code} · {row.article} -> {row.public_uuid}")

    @staticmethod
    def _report(errors):
        lines = "\n".join(f"  - {error}" for error in errors)
        return f"No se cargó ninguna fuente. Corrige estas filas:\n{lines}"
