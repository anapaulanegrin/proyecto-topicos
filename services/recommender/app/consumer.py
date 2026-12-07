"""Consumidor de catalog.cleaned en un hilo propio, con su propia conexión."""
import logging
import threading
import time

import pika

log = logging.getLogger("recommender.consumer")

FIRST_RETRY_SECONDS = 2
MAX_RETRY_SECONDS = 30


class CatalogConsumer:
    def __init__(self, url: str, queue: str, builder):
        self.url = url
        self.queue = queue
        self.builder = builder
        self.connected = False
        self._retry = FIRST_RETRY_SECONDS

    def start(self) -> None:
        threading.Thread(target=self._run, name="consumer", daemon=True).start()

    def _run(self) -> None:
        while True:
            try:
                self._consume()
            except Exception as error:
                log.warning("RabbitMQ no disponible (%r); reconexión en %s s", error, self._retry)
            self.connected = False
            time.sleep(self._retry)
            self._retry = min(self._retry * 2, MAX_RETRY_SECONDS)

    def _consume(self) -> None:
        connection = pika.BlockingConnection(pika.URLParameters(self.url))
        try:
            channel = connection.channel()
            channel.queue_declare(queue=self.queue, durable=True)
            channel.basic_qos(prefetch_count=1)
            channel.basic_consume(queue=self.queue, on_message_callback=self._on_message)
            self.connected, self._retry = True, FIRST_RETRY_SECONDS
            log.info('Escuchando la cola durable "%s"', self.queue)
            channel.start_consuming()
        finally:
            if connection.is_open:
                connection.close()

    def _on_message(self, channel, method, _properties, body) -> None:
        # ack inmediato: la construcción corre en otro hilo y, si el proceso cae,
        # al arrancar se concilia igual con system_state
        channel.basic_ack(delivery_tag=method.delivery_tag)
        detail = "construcción en curso, no se inicia otra" if self.builder.busy else "se concilia"
        log.info("catalog.cleaned recibido y confirmado (%s): %s", detail, body.decode("utf-8", "replace"))
        self.builder.notify()
