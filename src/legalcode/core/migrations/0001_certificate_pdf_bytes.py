from django.db import migrations


def add_pdf_column(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute(
            "ALTER TABLE generated_document ADD COLUMN IF NOT EXISTS certificate_pdf_bytes bytea"
        )


class Migration(migrations.Migration):
    dependencies = []
    operations = [migrations.RunPython(add_pdf_column)]
