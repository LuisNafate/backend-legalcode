import os
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

from . import base
from .base import *  # noqa: F403

DEBUG = os.getenv("DJANGO_DEBUG", "true").lower() in {"1", "true", "yes", "on"}
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "unsafe-development-key-change-me")
ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost").split(",")
    if host.strip()
]

# En local, Vite reenvía /api a Django y cambia la cabecera Host (changeOrigin), así que el
# Origin del navegador ya no coincide con el host de Django. Se confía solo en el origen
# explícito del frontend, el mismo que se usa para los enlaces de correo. Django lo compara
# como texto exacto, por eso se normaliza a esquema://host[:puerto].
frontend_origin = urlsplit(base.LEGALCODE_FRONTEND_ORIGIN)
if (
    frontend_origin.scheme not in {"http", "https"}
    or not frontend_origin.hostname
    or "*" in frontend_origin.netloc
    or frontend_origin.path not in {"", "/"}
    or frontend_origin.query
    or frontend_origin.fragment
):
    raise ImproperlyConfigured(
        "LEGALCODE_FRONTEND_ORIGIN debe ser un origen como http://localhost:5173, "
        "sin ruta ni comodines."
    )
CSRF_TRUSTED_ORIGINS = [f"{frontend_origin.scheme}://{frontend_origin.netloc}"]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("POSTGRES_DB", "legalcode"),
        "USER": os.getenv("POSTGRES_USER", "legalcode_app"),
        "PASSWORD": os.getenv("POSTGRES_PASSWORD", "legalcode_local"),
        "HOST": os.getenv("POSTGRES_HOST", "127.0.0.1"),
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 0,
    }
}
