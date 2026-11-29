import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models


class UserAccountManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("El correo es obligatorio")
        user = self.model(email=self.normalize_email(email), **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user


class UserAccount(AbstractBaseUser):
    id = models.BigAutoField(primary_key=True)
    public_uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    email = models.EmailField(max_length=254, unique=True, null=True)  # noqa: DJ001
    full_name = models.CharField(max_length=150)
    password = models.CharField(max_length=128, db_column="password_hash")
    sex = models.CharField(  # noqa: DJ001
        max_length=20, default="PREFER_NOT_TO_SAY", null=True
    )
    profile_type = models.CharField(max_length=20, null=True)  # noqa: DJ001
    avatar_storage_key = models.TextField(null=True)  # noqa: DJ001
    adult_declared_at = models.DateTimeField()
    status = models.CharField(max_length=20, default="INACTIVE")
    failed_login_count = models.SmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True)
    last_activity_at = models.DateTimeField(null=True)
    inactivity_notice_at = models.DateTimeField(null=True)
    deletion_scheduled_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserAccountManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name", "adult_declared_at"]

    class Meta:
        managed = False
        db_table = "user_account"

    @property
    def is_active(self):
        return self.status == "ACTIVE"

    def __str__(self):
        return self.email or str(self.public_uuid)
