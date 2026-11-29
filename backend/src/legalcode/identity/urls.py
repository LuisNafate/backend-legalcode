from django.urls import path

from .google import GoogleRegistrationView, google_callback, google_start
from .views import EmailVerificationView, RegistrationOptionsView, RegistrationView, SessionView

urlpatterns = [
    path("google/", google_start, name="google-start"),
    path("google/callback/", google_callback, name="google-callback"),
    path("google/registration/", GoogleRegistrationView.as_view(), name="google-registration"),
    path("registration-options/", RegistrationOptionsView.as_view(), name="registration-options"),
    path("registrations/", RegistrationView.as_view(), name="registration"),
    path("email-verifications/", EmailVerificationView.as_view(), name="email-verification"),
    path("session/", SessionView.as_view(), name="session"),
]
