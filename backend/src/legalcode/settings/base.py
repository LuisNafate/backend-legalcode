import os
from pathlib import Path

from dotenv import load_dotenv

SRC_DIR = Path(__file__).resolve().parents[2]
PASSWORD_RESET_TIMEOUT = 30 * 60
BACKEND_DIR = SRC_DIR.parent
load_dotenv(BACKEND_DIR / ".env")

COURSE_CONTENT_DIR = Path(
    os.getenv("LEGALCODE_COURSE_CONTENT_DIR", str(BACKEND_DIR / "docs" / "content"))
)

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
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
RESEND_FROM_EMAIL = os.getenv("RESEND_FROM_EMAIL", "")
LEGALCODE_FRONTEND_ORIGIN = os.getenv("LEGALCODE_FRONTEND_ORIGIN", "http://localhost:5173")
GOOGLE_CLIENT_ID = os.getenv("LEGALCODE_GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("LEGALCODE_GOOGLE_CLIENT_SECRET", "")
GOOGLE_REDIRECT_URI = os.getenv("LEGALCODE_GOOGLE_REDIRECT_URI", "")
MONGO_URI = os.getenv("MONGO_URI", "")
MONGO_DATABASE = os.getenv("MONGO_DATABASE", "legalcode")

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    "private": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
        "OPTIONS": {
            "location": os.getenv(
                "LEGALCODE_PRIVATE_STORAGE_DIR", str(BACKEND_DIR / ".local/private")
            )
        },
    },
}
if os.getenv("LEGALCODE_OBJECT_BUCKET"):
    STORAGES["private"] = {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": os.getenv("LEGALCODE_OBJECT_BUCKET"),
            "endpoint_url": os.getenv("LEGALCODE_OBJECT_ENDPOINT") or None,
            "region_name": os.getenv("AWS_REGION") or None,
            "default_acl": None,
        },
    }
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "")
BREVO_FROM_EMAIL = os.getenv("BREVO_FROM_EMAIL", "")
