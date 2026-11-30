import time

from django.core.management.base import BaseCommand
from django.db import connections

from legalcode.outbox.worker import process_one


class Command(BaseCommand):
    help = "Procesa eventos pendientes de verificación de correo del outbox."

    def add_arguments(self, parser):
        parser.add_argument("--max-events", type=int, default=100)
        parser.add_argument("--watch", action="store_true", help="Revisa la cola cada 10 segundos.")

    def handle(self, *args, **options):
        if not options["watch"]:
            self.process_batch(options["max_events"], report_empty=True)
            return

        self.stdout.write("Procesamiento continuo de correos de verificación activado.")
        while True:
            try:
                self.process_batch(options["max_events"])
            except Exception as error:
                self.stderr.write(f"Error al procesar la cola de verificación: {type(error).__name__}")
            finally:
                connections.close_all()
            time.sleep(10)

    def process_batch(self, max_events, *, report_empty=False):
        processed = 0
        for _ in range(max_events):
            outcome = process_one()
            if outcome == "idle":
                break
            processed += 1
            self.stdout.write(outcome)
        if processed or report_empty:
            self.stdout.write(self.style.SUCCESS(f"Eventos procesados: {processed}"))
