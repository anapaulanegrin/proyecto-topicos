import logging

import uvicorn

from app.api import create_app
from app.builder import Builder
from app.config import load_config
from app.consumer import CatalogConsumer
from app.db import connect
from app.store import Repository

# Presupuesto de la consulta por request, dentro de los 100 ms
REQUEST_DB_TIMEOUT_MS = 80


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
    logging.getLogger("pika").setLevel(logging.CRITICAL)

    config = load_config()
    builder = Builder(Repository(connect(config.mongo_uri)), config.retrain_interval_seconds)
    consumer = CatalogConsumer(config.rabbitmq_url, config.catalog_queue, builder)
    requests = Repository(connect(config.mongo_uri, timeoutMS=REQUEST_DB_TIMEOUT_MS))

    builder.start()
    consumer.start()
    uvicorn.run(
        create_app(builder, consumer, requests.seen_movies),
        host="0.0.0.0",
        port=config.port,
        access_log=False,
    )


main()
