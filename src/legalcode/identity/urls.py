from django.urls import path

from .views import EmailVerificationView, RegistrationOptionsView, RegistrationView, SessionView

urlpatterns = [
    path("registration-options/", RegistrationOptionsView.as_view(), name="registration-options"),
    path("registrations/", RegistrationView.as_view(), name="registration"),
    path("email-verifications/", EmailVerificationView.as_view(), name="email-verification"),
    path("session/", SessionView.as_view(), name="session"),
]
