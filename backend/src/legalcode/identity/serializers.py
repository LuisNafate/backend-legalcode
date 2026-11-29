from rest_framework import serializers


class LegalDocumentSerializer(serializers.Serializer):
    document_uuid = serializers.UUIDField()
    type = serializers.ChoiceField(choices=["PRIVACY_NOTICE", "TERMS"])
    version = serializers.CharField()
    url = serializers.URLField()
    effective_from = serializers.DateTimeField()


class ProcessingPurposeSerializer(serializers.Serializer):
    purpose_uuid = serializers.UUIDField()
    code = serializers.CharField()
    description = serializers.CharField()
    type = serializers.ChoiceField(choices=["REQUIRED", "OPTIONAL"])


class RegistrationOptionsSerializer(serializers.Serializer):
    terms = LegalDocumentSerializer()
    privacy_notice = LegalDocumentSerializer()
    purposes = ProcessingPurposeSerializer(many=True)


class PurposeDecisionSerializer(serializers.Serializer):
    purpose_uuid = serializers.UUIDField()
    granted = serializers.BooleanField()


class RegistrationRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(
        min_length=12, max_length=128, trim_whitespace=False, write_only=True
    )
    full_name = serializers.CharField(min_length=1, max_length=150)
    declares_legal_age = serializers.BooleanField()
    terms_document_uuid = serializers.UUIDField()
    purposes = PurposeDecisionSerializer(many=True, allow_empty=False)

    def validate_declares_legal_age(self, value):
        if value is not True:
            raise serializers.ValidationError("Debes declarar que eres mayor de edad.")
        return value

    def validate_purposes(self, value):
        purpose_uuids = [item["purpose_uuid"] for item in value]
        if len(purpose_uuids) != len(set(purpose_uuids)):
            raise serializers.ValidationError("No repitas una finalidad.")
        return value


class RegistrationCreatedSerializer(serializers.Serializer):
    account_uuid = serializers.UUIDField()


class GoogleRegistrationSerializer(RegistrationRequestSerializer):
    email = None
    password = None


class EmailVerificationSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=1024, trim_whitespace=False, write_only=True)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)


class SessionUserSerializer(serializers.Serializer):
    publicId = serializers.UUIDField()
    fullName = serializers.CharField()
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=["USER", "ADMIN"])


class SessionSerializer(serializers.Serializer):
    user = SessionUserSerializer()
    issuedAt = serializers.DateTimeField()


class ErrorSerializer(serializers.Serializer):
    code = serializers.CharField()
    detail = serializers.CharField()
    fields = serializers.DictField(required=False)
