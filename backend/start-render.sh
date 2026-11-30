#!/bin/sh
set -eu

python src/manage.py migrate sessions --noinput

if [ "${EMAIL_VERIFICATION_PROVIDER:-}" = "legalcode.outbox.providers.ResendEmailProvider" ] &&
   [ -n "${RESEND_API_KEY:-}" ] && [ -n "${RESEND_FROM_EMAIL:-}" ]; then
    python src/manage.py process_email_verification_outbox --watch &
fi

exec gunicorn legalcode.wsgi:application --bind "0.0.0.0:${PORT}" --workers 2 --timeout 60
