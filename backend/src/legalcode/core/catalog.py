from django.db import connection
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from legalcode.identity.sessions import LegalCodeSessionAuthentication

CATALOG_SQL = """
SELECT course.public_uuid, course.code, course.title, course.description,
       version.id AS version_id, version.public_uuid AS version_uuid, version.version_no,
       stats.total, stats.completed, stats.stars, progress.mastery_status,
       EXISTS (SELECT 1 FROM learning_attempt
               WHERE user_id = owner.id AND course_version_id = version.id) AS attempted
FROM course
CROSS JOIN (SELECT %s::bigint AS id) AS owner
JOIN LATERAL (
    SELECT id, public_uuid, version_no
    FROM course_version WHERE course_id = course.id AND status = 'PUBLISHED'
    ORDER BY version_no DESC LIMIT 1
) AS version ON TRUE
LEFT JOIN course_progress AS progress
  ON progress.course_version_id = version.id AND progress.user_id = owner.id
CROSS JOIN LATERAL (
    SELECT count(*) AS total, count(points.best_stars) AS completed,
           coalesce(sum(points.best_stars), 0) AS stars
    FROM level
    LEFT JOIN level_progress AS points ON points.level_id = level.id AND points.user_id = owner.id
    WHERE level.course_version_id = version.id AND level.status = 'PUBLISHED'
) AS stats
WHERE course.code IN ('LFDA', 'LFPDPPP', 'LFEA')
  AND (%s::uuid IS NULL OR course.public_uuid = %s::uuid)
ORDER BY course.code
"""


def _summary(row):
    total, completed, stars = row["total"], row["completed"], row["stars"]
    progress = "NOT_STARTED"
    if row["mastery_status"] == "PASSED":
        progress = "MASTERED"
    elif completed or row["attempted"]:
        progress = "IN_PROGRESS"
    return {
        "publicId": row["public_uuid"],
        "legalCode": row["code"],
        "title": row["title"],
        "description": row["description"],
        "activeVersion": {"publicId": row["version_uuid"], "versionNumber": row["version_no"]},
        "progressState": progress,
        "completedLevels": completed,
        "totalLevels": total,
        "progressPercent": round(100 * completed / total) if total else 0,
        "totalStars": stars,
        "accent": {"LFDA": "coral", "LFPDPPP": "green", "LFEA": "sun"}[row["code"]],
    }


def _catalog(owner_id, course_uuid=None):
    with connection.cursor() as cursor:
        cursor.execute(CATALOG_SQL, [owner_id, course_uuid, course_uuid])
        columns = [column.name for column in cursor.description]
        rows = [dict(zip(columns, row, strict=True)) for row in cursor.fetchall()]
        if course_uuid is None:
            return [_summary(row) for row in rows]
        if not rows:
            return None
        row = rows[0]
        cursor.execute(
            """
            SELECT level.public_uuid, level.position, level.title, progress.best_stars
            FROM level
            LEFT JOIN level_progress AS progress
              ON progress.level_id = level.id AND progress.user_id = %s
            WHERE level.course_version_id = %s AND level.status = 'PUBLISHED'
            ORDER BY level.position
            """,
            [owner_id, row["version_id"]],
        )
        levels = []
        available = True
        for uuid, position, title, stars in cursor.fetchall():
            status = "PASSED" if stars is not None else "AVAILABLE" if available else "LOCKED"
            levels.append({
                "publicId": uuid, "kind": "REGULAR", "order": position, "title": title,
                "description": "", "questionCount": 10, "status": status, "bestStars": stars,
            })
            available = available and stars is not None
        return {
            **_summary(row),
            "introduction": row["description"],
            "levels": levels,
            "mastery": {
                "publicId": row["version_uuid"], "kind": "MASTERY", "order": len(levels) + 1,
                "title": "Examen de maestría", "description": "", "questionCount": 20,
                "status": row["mastery_status"] or "LOCKED", "bestStars": None,
            },
        }


class VersionSerializer(serializers.Serializer):
    publicId = serializers.UUIDField()
    versionNumber = serializers.IntegerField()


class CourseSummarySerializer(serializers.Serializer):
    publicId = serializers.UUIDField()
    legalCode = serializers.ChoiceField(choices=["LFDA", "LFPDPPP", "LFEA"])
    title = serializers.CharField()
    description = serializers.CharField()
    activeVersion = VersionSerializer()
    progressState = serializers.ChoiceField(choices=["NOT_STARTED", "IN_PROGRESS", "MASTERED"])
    completedLevels = serializers.IntegerField()
    totalLevels = serializers.IntegerField()
    progressPercent = serializers.IntegerField()
    totalStars = serializers.IntegerField()
    accent = serializers.ChoiceField(choices=["coral", "green", "sun"])


class CourseNodeSerializer(serializers.Serializer):
    publicId = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=["REGULAR", "MASTERY"])
    order = serializers.IntegerField()
    title = serializers.CharField()
    description = serializers.CharField(allow_blank=True)
    questionCount = serializers.IntegerField()
    status = serializers.ChoiceField(choices=["LOCKED", "AVAILABLE", "PASSED"])
    bestStars = serializers.IntegerField(allow_null=True)


class CourseDetailSerializer(CourseSummarySerializer):
    introduction = serializers.CharField()
    levels = CourseNodeSerializer(many=True)
    mastery = CourseNodeSerializer()


class CourseListView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(responses=CourseSummarySerializer(many=True), tags=["Cursos"])
    def get(self, request):
        return Response(_catalog(request.user.pk), headers={"Cache-Control": "no-store"})


class CourseDetailView(APIView):
    authentication_classes = [LegalCodeSessionAuthentication]

    @extend_schema(responses={200: CourseDetailSerializer, 404: None}, tags=["Cursos"])
    def get(self, request, course_uuid):
        course = _catalog(request.user.pk, course_uuid)
        if course is None:
            return Response({"detail": "Curso no encontrado."}, status=404)
        return Response(course, headers={"Cache-Control": "no-store"})
