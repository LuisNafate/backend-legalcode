import json

from django.db import connection
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication

CONTEXTS = ("GLOBAL", "LEVEL", "MASTERY", "AUDITOR", "GLOSSARY")


class LexQuery(serializers.Serializer):
    context = serializers.ChoiceField(choices=CONTEXTS, default="GLOBAL")
    node = serializers.UUIDField(required=False)


class LexOption(serializers.Serializer):
    order = serializers.IntegerField()
    label = serializers.CharField()
    targetNodePublicId = serializers.UUIDField(allow_null=True)
    glossaryEntryPublicId = serializers.UUIDField(allow_null=True)


class LexDialog(serializers.Serializer):
    publicId = serializers.UUIDField()
    message = serializers.CharField()
    expression = serializers.ChoiceField(
        choices=("GREETING", "THINKING", "COMPLIANT", "WARNING", "IDLE")
    )
    altText = serializers.CharField()
    options = LexOption(many=True)


class LexDialogView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(
        parameters=[LexQuery],
        responses={200: LexDialog, 204: None, 400: None, 404: None},
        tags=["Lex"],
    )
    def get(self, request):
        query = LexQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        context = query.validated_data["context"]
        selected = query.validated_data.get("node")
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT node.public_uuid, node.message, expression.code, expression.alt_text,
                       COALESCE(jsonb_agg(jsonb_build_object(
                           'order', option.position,
                           'label', option.label,
                           'targetNodePublicId', target.public_uuid,
                           'glossaryEntryPublicId', option.glossary_entry_uuid
                       ) ORDER BY option.position) FILTER (
                           WHERE target.id IS NOT NULL OR option.glossary_entry_uuid IS NOT NULL
                       ), '[]'::jsonb)::text
                FROM lex_dialog_node AS node
                JOIN lex_expression AS expression ON expression.id = node.expression_id
                LEFT JOIN lex_dialog_option AS option ON option.node_id = node.id
                LEFT JOIN lex_dialog_node AS target
                  ON target.id = option.target_node_id
                 AND target.context = node.context AND target.status = 'PUBLISHED'
                WHERE node.context = %s AND node.status = 'PUBLISHED'
                  AND (CASE WHEN %s::uuid IS NULL THEN node.is_root ELSE node.public_uuid = %s END)
                GROUP BY node.id, expression.id
                """,
                [context, selected, selected],
            )
            row = cursor.fetchone()
        if row is None:
            if selected is not None:
                raise NotFound()
            return Response(status=204)
        public_id, message, expression, alt_text, options = row
        return Response({
            "publicId": public_id, "message": message, "expression": expression,
            "altText": alt_text, "options": json.loads(options),
        })
