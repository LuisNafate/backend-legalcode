from .base import *  # noqa: F403

SECRET_KEY = "test-only-secret-key"
ALLOWED_HOSTS = ["127.0.0.1", "localhost", "testserver"]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
IDEMPOTENCY_HMAC_KEYS = {1: "test-idempotency-hmac-key-32-bytes"}
IDEMPOTENCY_ACTIVE_HMAC_KEY_VERSION = 1
