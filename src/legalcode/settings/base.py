import os
from pathlib import Path

from dotenv import load_dotenv

SRC_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = SRC_DIR.parent
load_dotenv(BACKEND_DIR / ".env")

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "")
DEBUG = False
ALLOWED_HOSTS: list[str] = []

INSTALLED_APPS = [
    "django.contrib.sessions",
    "rest_framework",
    "drf_spectacular",
    "legalcode.accounts",
    "legalcode.core",
    "legalcode.identity",
    "legalcode.outbox",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
]

ROOT_URLCONF = "legalcode.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": []},
    }
]
WSGI_APPLICATION = "legalcode.wsgi.application"
ASGI_APPLICATION = "legalcode.asgi.application"

USE_TZ = True
TIME_ZONE = "UTC"
LANGUAGE_CODE = "es-mx"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "UNAUTHENTICATED_USER": None,
}

SPECTACULAR_SETTINGS = {
    "TITLE": "LegalCode API",
    "DESCRIPTION": "API de aprendizaje legal y auditoría normativa de LegalCode.",
    "VERSION": "0.1.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "accounts.UserAccount"
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"

IDEMPOTENCY_ACTIVE_HMAC_KEY_VERSION = int(
    os.getenv("IDEMPOTENCY_ACTIVE_HMAC_KEY_VERSION", "1")
)
IDEMPOTENCY_HMAC_KEYS = {
    IDEMPOTENCY_ACTIVE_HMAC_KEY_VERSION: os.getenv("IDEMPOTENCY_HMAC_KEY", "")
}
EMAIL_VERIFICATION_PROVIDER = os.getenv(
    "EMAIL_VERIFICATION_PROVIDER", "legalcode.outbox.providers.ConsoleEmailProvider"
)
# Vigencia del enlace, contada desde que se creó el evento de verificación.
EMAIL_VERIFICATION_MAX_AGE_SECONDS = int(
    os.getenv("EMAIL_VERIFICATION_MAX_AGE_SECONDS", str(48 * 60 * 60))
)
# Página de React que confirma el correo; {token} se sustituye ya codificado para URL.
EMAIL_VERIFICATION_URL = os.getenv(
    "EMAIL_VERIFICATION_URL", "http://localhost:5173/#/verificar-correo?token={token}"
)
