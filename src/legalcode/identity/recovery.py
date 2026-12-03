from datetime import timedelta
from uuid import uuid4

from django.contrib.auth.tokens import default_token_generator
from django.db import connection, transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from legalcode.accounts.models import UserAccount

RESET_EVENT = "identity.password_reset_requested"


def account_stamp(account):
    return salted_hmac("legalcode.reset.recipient", f"{account.email}:{account.password}").hexdigest()


class RecoveryThrottle(AnonRateThrottle):
    rate = "20/hour"
    scope = "password_recovery"


class EmailInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class PasswordInput(serializers.Serializer):
    account = serializers.UUIDField()
    token = serializers.CharField(max_length=128)
    password = serializers.CharField(min_length=12, max_length=128, trim_whitespace=False)


class RecoveryView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]
    throttle_classes = [RecoveryThrottle]


class RequestResetView(RecoveryView):
    @extend_schema(request=EmailInput, responses={202: None})
    def post(self, request):
        form = EmailInput(data=request.data)
        form.is_valid(raise_exception=True)
        with transaction.atomic(), connection.cursor() as cursor:
            account = UserAccount.objects.select_for_update().filter(
                email=form.validated_data["email"].casefold(), status="ACTIVE"
            ).first()
            if account and account.has_usable_password():
                cursor.execute(
                    """INSERT INTO outbox_event(event_uuid,event_type,aggregate_uuid,payload)
                       SELECT %s,%s,%s,jsonb_build_object('stamp', %s::text)
                       WHERE NOT EXISTS (SELECT 1 FROM outbox_event WHERE event_type=%s
                            AND aggregate_uuid=%s AND created_at > %s)""",
                    [uuid4(), RESET_EVENT, account.public_uuid, account_stamp(account),
                     RESET_EVENT, account.public_uuid, timezone.now() - timedelta(minutes=5)],
                )
        return Response(status=202)


class ConfirmResetView(RecoveryView):
    @extend_schema(request=PasswordInput, responses={204: None})
    def post(self, request):
        form = PasswordInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        with transaction.atomic():
            account = UserAccount.objects.select_for_update().filter(
                public_uuid=data["account"], status="ACTIVE"
            ).first()
            if not account or not account.has_usable_password() or not default_token_generator.check_token(
                account, data["token"]
            ):
                return Response({"detail": "El enlace es inválido o ya venció."}, status=400)
            account.set_password(data["password"])
            account.failed_login_count = 0
            account.locked_until = None
            account.save(update_fields=["password", "failed_login_count", "locked_until", "updated_at"])
        return Response(status=204)
