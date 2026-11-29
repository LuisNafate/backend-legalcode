from django.urls import path

from .catalog import CourseDetailView, CourseListView
from .certificates import CertificateIssueView, CertificatePdfView, CertificateVerificationView
from .glossary import GlossaryView
from .learning import AttemptAnswerView, AttemptStartView, LatestResultView
from .views import HealthView

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("courses/", CourseListView.as_view(), name="course-list"),
    path("courses/<uuid:course_uuid>/", CourseDetailView.as_view(), name="course-detail"),
    path("courses/<uuid:course_uuid>/glossary/", GlossaryView.as_view(), name="course-glossary"),
    path("learning/attempts/", AttemptStartView.as_view(), name="attempt-start"),
    path("learning/attempts/<uuid:attempt_uuid>/answers/",
         AttemptAnswerView.as_view(), name="attempt-answer"),
    path("courses/<uuid:course_uuid>/nodes/<uuid:node_uuid>/result/",
         LatestResultView.as_view(), name="node-result"),
    path("course-versions/<uuid:version_uuid>/certificate/",
         CertificateIssueView.as_view(), name="certificate-issue"),
    path("certificates/<uuid:certificate_uuid>/pdf/", CertificatePdfView.as_view(),
         name="certificate-pdf"),
    path("certificates/<uuid:certificate_uuid>/verification/",
         CertificateVerificationView.as_view(), name="certificate-verification"),
]
