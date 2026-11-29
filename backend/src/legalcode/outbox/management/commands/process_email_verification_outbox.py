from django.core.management.base import BaseCommand

from legalcode.outbox.worker import process_one


class Command(BaseCommand):
    help = "Procesa eventos pendientes de verificación de correo del outbox."

    def add_arguments(self, parser):
        parser.add_argument("--max-events", type=int, default=100)

    def handle(self, *args, **options):
        processed = 0
        for _ in range(options["max_events"]):
            outcome = process_one()
            if outcome == "idle":
                break
            processed += 1
            self.stdout.write(outcome)
        self.stdout.write(self.style.SUCCESS(f"Eventos procesados: {processed}"))
