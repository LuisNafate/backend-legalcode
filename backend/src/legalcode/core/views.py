from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import HealthResponseSerializer


class HealthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        operation_id="health_check",
        summary="Comprobar que el proceso HTTP está disponible",
        responses={200: HealthResponseSerializer},
        tags=["Sistema"],
    )
    def get(self, request):
        return Response({"status": "ok", "service": "legalcode-backend"})
