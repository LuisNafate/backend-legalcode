from django.db import connection
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication


class ProfileProgressView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(operation_id="readProfileProgress", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT c.id, c.title, v.version_no, l.public_uuid, l.title, p.best_stars
                FROM level_progress p JOIN level l ON l.id=p.level_id
                JOIN course_version v ON v.id=l.course_version_id
                JOIN course c ON c.id=v.course_id WHERE p.user_id=%s
                ORDER BY c.title, v.version_no, l.position
                """,
                [request.user.pk],
            )
            levels = cursor.fetchall()
            cursor.execute(
                """
                SELECT c.id, c.title, v.version_no, v.public_uuid
                FROM course_progress p JOIN course_version v ON v.id=p.course_version_id
                JOIN course c ON c.id=v.course_id
                WHERE p.user_id=%s AND p.mastery_status='PASSED' ORDER BY c.title, v.version_no
                """,
                [request.user.pk],
            )
            masteries = cursor.fetchall()
            cursor.execute(
                """
                SELECT count(*), count(*) FILTER (WHERE global_status='COMPLIANT')
                FROM audit_run WHERE initiated_by=%s AND status='COMPLETED'
                """,
                [request.user.pk],
            )
            audit_count, compliant_count = cursor.fetchone()
            cursor.execute(
                """
                SELECT a.code, a.name, a.description, a.criteria_type, a.criteria_value,
                       a.course_id, ua.achievement_id IS NOT NULL
                FROM achievement a LEFT JOIN user_achievement ua
                  ON ua.achievement_id=a.id AND ua.user_id=%s ORDER BY a.id
                """,
                [request.user.pk],
            )
            achievements = cursor.fetchall()
        earned = []
        for code, name, description, kind, goal, course_id, awarded in achievements:
            scoped_levels = [item for item in levels if course_id is None or item[0] == course_id]
            totals = {
                "LEVELS_COMPLETED": len(scoped_levels),
                "PERFECT_LEVEL": sum(item[-1] == 5 for item in scoped_levels),
                "COURSE_MASTERED": sum(course_id is None or item[0] == course_id
                                      for item in masteries),
                "FIRST_AUDIT": audit_count if course_id is None else 0,
                "COMPLIANT_AUDIT": compliant_count if course_id is None else 0,
            }
            if awarded or totals[kind] >= goal:
                earned.append({"code": code, "name": name, "description": description})
        return Response(
            {
                "levels": [{"course": course, "version": version, "publicId": public_id,
                            "title": title, "stars": stars}
                           for _, course, version, public_id, title, stars in levels],
                "masteries": [{"course": course, "version": version, "publicId": public_id}
                             for _, course, version, public_id in masteries],
                "achievements": earned,
            },
            headers={"Cache-Control": "no-store"},
        )
