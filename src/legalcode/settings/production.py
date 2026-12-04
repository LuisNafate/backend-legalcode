import os
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

from . import base
from .base import *  # noqa: F403

DEBUG = False
SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
public_origin = urlsplit(base.LEGALCODE_FRONTEND_ORIGIN)
if public_origin.scheme != "https" or not public_origin.hostname:
    raise ImproperlyConfigured("LEGALCODE_FRONTEND_ORIGIN debe usar HTTPS.")

legalcode_hosts = ("legalcode.online", "backend-legalcode.onrender.com")
ALLOWED_HOSTS = list(dict.fromkeys((public_origin.hostname, *legalcode_hosts)))
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys([
    base.LEGALCODE_FRONTEND_ORIGIN,
    *(f"https://{host}" for host in legalcode_hosts),
]))
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = True
SECURE_HSTS_SECONDS = 86400
SECURE_CONTENT_TYPE_NOSNIFF = True
STATIC_URL = "/static/"
WHITENOISE_ROOT = os.getenv("LEGALCODE_WEB_ROOT", "/app/web")
WHITENOISE_INDEX_FILE = True
MIDDLEWARE = [
    base.MIDDLEWARE[0],
    "whitenoise.middleware.WhiteNoiseMiddleware",
    *base.MIDDLEWARE[1:],
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ["POSTGRES_DB"],
        "USER": os.environ["POSTGRES_USER"],
        "PASSWORD": os.environ["POSTGRES_PASSWORD"],
        "HOST": os.environ["POSTGRES_HOST"],
        "PORT": os.getenv("POSTGRES_PORT", "5432"),
        "OPTIONS": {"sslmode": "require"},
    },
}
