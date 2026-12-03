#!/bin/sh
set -eu

python src/manage.py migrate core --noinput
python src/manage.py migrate sessions --noinput

case "${EMAIL_VERIFICATION_PROVIDER:-}" in
    legalcode.outbox.providers.ResendEmailProvider)
        if [ -n "${RESEND_API_KEY:-}" ] && [ -n "${RESEND_FROM_EMAIL:-}" ]; then
            python src/manage.py process_email_verification_outbox --watch &
        fi
        ;;
    legalcode.outbox.providers.BrevoEmailProvider)
        if [ -n "${BREVO_API_KEY:-}" ] && [ -n "${BREVO_FROM_EMAIL:-}" ]; then
            python src/manage.py process_email_verification_outbox --watch &
        else
            echo "Brevo: configure BREVO_API_KEY y BREVO_FROM_EMAIL." >&2
        fi
        ;;
esac

exec gunicorn legalcode.wsgi:application --bind "0.0.0.0:${PORT}" --workers 2 --timeout 60
