"""Destino de las pruebas de integración: solo bases PostgreSQL desechables.

Las pruebas confirman cuentas, aceptaciones y consentimientos que la BD conserva como
evidencia de solo inserción (migraciones 010, 012 y 013), así que nunca deben apuntar a
la base de desarrollo. Se sigue la convención de nombres de la suite de BD-legalcode.
"""

import os

DISPOSABLE_PREFIX = "legalcode_test_"


def database_options():
    name = os.getenv("POSTGRES_DB", "")
    if not name.startswith(DISPOSABLE_PREFIX):
        raise RuntimeError(
            "Las pruebas de integración escriben evidencia permanente. Define POSTGRES_DB "
            f"con una base desechable '{DISPOSABLE_PREFIX}*' (valor actual: {name or 'vacío'})."
        )
    return {
        "dbname": name,
        "user": os.getenv("POSTGRES_USER", "legalcode_app"),
        "password": os.getenv("POSTGRES_PASSWORD", "legalcode_local"),
        "host": os.getenv("POSTGRES_HOST", "127.0.0.1"),
        "port": os.getenv("POSTGRES_PORT", "5432"),
    }


def assert_connected_to_disposable(cursor, expected_name):
    """Recibe un cursor de psycopg o de Django y verifica la base realmente conectada."""
    cursor.execute("SELECT current_database()")
    current = cursor.fetchone()[0]
    if current != expected_name or not current.startswith(DISPOSABLE_PREFIX):
        raise RuntimeError(
            f"Conexión inesperada a la base {current!r}; se esperaba {expected_name!r}."
        )
