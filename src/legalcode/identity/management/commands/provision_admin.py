"""Aprovisiona el rol ADMIN para una cuenta ya registrada y verificada.

Lo ejecuta el responsable del entorno con acceso al servidor. No crea cuentas: la persona se
registra primero por el flujo público (que asigna el rol USER) y confirma su correo. Repetirlo
para la misma cuenta no cambia nada.
"""

from uuid import uuid4

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from psycopg.types.json import Jsonb


def provision_admin(email):
    """Asigna ADMIN a la cuenta activa con ese correo. Devuelve (account_uuid, changed)."""
    normalized = email.strip().casefold()
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute(
            "SELECT id, public_uuid, status FROM user_account WHERE email = %s FOR UPDATE",
            [normalized],
        )
        account = cursor.fetchone()
        if account is None:
            raise CommandError(
                "No existe una cuenta con ese correo. Regístrala primero desde el formulario "
                "público y confirma el correo."
            )
        account_id, account_uuid, status = account
        if status != "ACTIVE":
            raise CommandError(
                f"La cuenta está en estado {status}. Solo se aprovisiona una cuenta ACTIVE "
                "con el correo verificado."
            )
        cursor.execute(
            """
            SELECT coalesce(array_agg(role.code ORDER BY role.code), '{}')
            FROM user_role JOIN role ON role.id = user_role.role_id
            WHERE user_role.user_id = %s
            """,
            [account_id],
        )
        before = list(cursor.fetchone()[0])
        if "ADMIN" in before:
            return account_uuid, False
        cursor.execute(
            """
            INSERT INTO user_role (user_id, role_id)
            SELECT %s, id FROM role WHERE code = 'ADMIN'
            ON CONFLICT (user_id, role_id) DO NOTHING
            """,
            [account_id],
        )
        if cursor.rowcount != 1:
            raise CommandError("No existe el rol ADMIN en el catálogo de roles.")
        cursor.execute(
            """
            INSERT INTO admin_audit_log(actor_user_id, action, entity_type, entity_uuid,
                before_data, after_data, correlation_uuid)
            VALUES (NULL, 'PROVISION_ADMIN', 'USER_ACCOUNT', %s, %s, %s, %s)
            """,
            [
                account_uuid,
                Jsonb({"roles": before}),
                Jsonb({"roles": sorted({*before, "ADMIN"})}),
                uuid4(),
            ],
        )
        return account_uuid, True


class Command(BaseCommand):
    help = "Asigna el rol ADMIN a una cuenta registrada y verificada (primer administrador)."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True, help="Correo de la cuenta ya registrada.")

    def handle(self, *args, **options):
        account_uuid, changed = provision_admin(options["email"])
        if changed:
            self.stdout.write(
                self.style.SUCCESS(f"Cuenta {account_uuid} aprovisionada con el rol ADMIN.")
            )
        else:
            self.stdout.write(f"La cuenta {account_uuid} ya tenía el rol ADMIN; sin cambios.")
