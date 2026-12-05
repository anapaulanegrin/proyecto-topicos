"""Endpoints HTTP: leen la instantánea en RAM más una consulta indexada. Nunca calculan modelos."""
import logging
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

log = logging.getLogger("recommender.api")

DEFAULT_LIMIT = 12
MAX_LIMIT = 30


class Recommendations(BaseModel):
    movie_ids: list[str]
    strategy: Literal["svd", "baseline", "content"]


def clamp_limit(raw: str | None) -> int:
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_LIMIT
    return max(1, min(value, MAX_LIMIT))


def for_user(snapshot, user_id: str, limit: int, seen_lookup) -> Recommendations:
    if snapshot is None:
        return Recommendations(movie_ids=[], strategy="baseline")
    own = snapshot.users.get(user_id)
    ids, strategy = (own, "svd") if own is not None else (snapshot.baseline["ids"], "baseline")
    try:
        # Incluye votos posteriores al último entrenamiento
        seen = seen_lookup(user_id)
    except Exception as error:
        log.warning("No se pudo filtrar lo ya calificado por %s: %s", user_id, error)
        seen = set()
    return Recommendations(movie_ids=[m for m in ids if m not in seen][:limit], strategy=strategy)


def similar_to(snapshot, movie_id: str, limit: int) -> Recommendations:
    ids = snapshot.similar.get(movie_id, []) if snapshot else []
    return Recommendations(movie_ids=ids[:limit], strategy="content")


def create_app(builder, consumer, seen_lookup) -> FastAPI:
    app = FastAPI(title="DCIC-Flix26 recommender")

    @app.get("/health")
    def health():
        snapshot = builder.snapshot
        return {
            "status": "ok",
            "state": builder.state,
            "ready": snapshot is not None,
            "retraining": builder.retraining,
            "rabbitmqConnected": consumer.connected,
            "fingerprint": snapshot.fingerprint.to_doc() if snapshot else None,
            "builtAt": snapshot.built_at if snapshot else None,
        }

    @app.get("/recommendations/user/{user_id}", response_model=Recommendations)
    def user_recommendations(user_id: str, limit: str | None = None):
        return for_user(builder.snapshot, user_id, clamp_limit(limit), seen_lookup)

    @app.get("/recommendations/similar/{movie_id}", response_model=Recommendations)
    def similar_movies(movie_id: str, limit: str | None = None):
        return similar_to(builder.snapshot, movie_id, clamp_limit(limit))

    return app
