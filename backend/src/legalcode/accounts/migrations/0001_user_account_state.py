import uuid

import django.contrib.auth.base_user
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    operations = [
        migrations.CreateModel(
            name="UserAccount",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("password", models.CharField(db_column="password_hash", max_length=128)),
                (
                    "last_login",
                    models.DateTimeField(blank=True, null=True, verbose_name="last login"),
                ),
                ("public_uuid", models.UUIDField(default=uuid.uuid4, editable=False, unique=True)),
                ("email", models.EmailField(max_length=254, null=True, unique=True)),
                ("full_name", models.CharField(max_length=150)),
                ("sex", models.CharField(default="PREFER_NOT_TO_SAY", max_length=20, null=True)),
                ("profile_type", models.CharField(max_length=20, null=True)),
                ("avatar_storage_key", models.TextField(null=True)),
                ("adult_declared_at", models.DateTimeField()),
                ("status", models.CharField(default="INACTIVE", max_length=20)),
                ("failed_login_count", models.SmallIntegerField(default=0)),
                ("locked_until", models.DateTimeField(null=True)),
                ("last_activity_at", models.DateTimeField(null=True)),
                ("inactivity_notice_at", models.DateTimeField(null=True)),
                ("deletion_scheduled_at", models.DateTimeField(null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={"db_table": "user_account", "managed": False},
            managers=[("objects", django.contrib.auth.base_user.BaseUserManager())],
        )
    ]
