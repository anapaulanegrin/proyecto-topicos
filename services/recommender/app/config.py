import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    mongo_uri: str
    rabbitmq_url: str
    retrain_interval_seconds: float
    catalog_queue: str = "catalog.cleaned"
    port: int = 8000


def load_config() -> Config:
    return Config(
        mongo_uri=os.getenv("MONGO_URI", "mongodb://mongodb:27017/dcic_flix"),
        rabbitmq_url=os.getenv("RABBITMQ_URL", "amqp://guest:guest@rabbitmq:5672"),
        retrain_interval_seconds=float(os.getenv("RETRAIN_INTERVAL_MIN") or 10) * 60,
    )
