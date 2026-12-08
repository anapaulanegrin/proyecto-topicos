"""Acceso a MongoDB: ciclo de vida, datos de entrada y artefactos persistidos."""
from dataclasses import dataclass
from datetime import datetime, timezone

from pymongo.database import Database

# Se incrementa al cambiar algoritmos o parámetros, para no cargar artefactos viejos
SCHEMA_VERSION = 1
META_ID = "current"
BATCH = 2000


@dataclass(frozen=True)
class Signature:
    """Fingerprint de los datos de entrada."""

    curation_completed_at: datetime | None
    reviews_count: int
    reviews_max_updated_at: datetime | None

    def to_doc(self) -> dict:
        return {
            "curationCompletedAt": self.curation_completed_at,
            "reviewsCount": self.reviews_count,
            "reviewsMaxUpdatedAt": self.reviews_max_updated_at,
        }

    @classmethod
    def from_doc(cls, doc: dict) -> "Signature":
        return cls(doc.get("curationCompletedAt"), doc.get("reviewsCount"), doc.get("reviewsMaxUpdatedAt"))


@dataclass(frozen=True)
class Snapshot:
    """Todo lo que sirven los endpoints. Se reemplaza entera: nunca se muta."""

    similar: dict[str, list[str]]
    users: dict[str, list[str]]
    baseline: dict
    fingerprint: Signature
    built_at: datetime
    metrics: dict


def meta_matches(meta: dict | None, signature: Signature) -> bool:
    """Comprueba versión y curación de los metadatos sin leer todavía las colecciones."""
    if not meta or meta.get("schemaVersion") != SCHEMA_VERSION:
        return False
    fingerprint = meta.get("fingerprint") or {}
    return fingerprint.get("curationCompletedAt") == signature.curation_completed_at


def is_valid(meta: dict | None, signature: Signature, similar_count: int, users_count: int) -> bool:
    """Los artefactos sirven si son de esta curación, de esta versión y están completos.

    Una diferencia en las reseñas no los invalida: solo obliga a reentrenar lo colaborativo.
    """
    if not meta_matches(meta, signature):
        return False
    counts = meta.get("counts") or {}
    return counts.get("similar") == similar_count and counts.get("users") == users_count


def meta_document(snapshot: Snapshot) -> dict:
    return {
        "_id": META_ID,
        "schemaVersion": SCHEMA_VERSION,
        "fingerprint": snapshot.fingerprint.to_doc(),
        "builtAt": snapshot.built_at,
        "counts": {"similar": len(snapshot.similar), "users": len(snapshot.users)},
        "baseline": snapshot.baseline,
        "metrics": snapshot.metrics,
    }


def now() -> datetime:
    return datetime.now(timezone.utc)


class Repository:
    def __init__(self, db: Database):
        self.db = db

    def lifecycle(self) -> dict | None:
        return self.db.system_state.find_one({"_id": "lifecycle"})

    def _move_status(
        self,
        source: str,
        target: str,
        progress: int | None = None,
        stage_detail: str | None = None,
    ) -> bool:
        update: dict[str, object] = {"status": target, "updatedAt": now()}
        if progress is not None:
            update["progress"] = progress
        update["stageDetail"] = stage_detail
        result = self.db.system_state.update_one(
            {"_id": "lifecycle", "curationCompleted": True, "status": source},
            {"$set": update},
        )
        return result.modified_count == 1

    def set_ready(self) -> bool:
        return self._move_status("INDEXING", "READY", progress=100, stage_detail=None)

    def set_indexing(self) -> bool:
        return self._move_status(
            "READY",
            "INDEXING",
            progress=95,
            stage_detail="Actualizando recomendaciones personalizadas...",
        )

    def signature(self) -> Signature:
        summary = self.db.audit_logs.find_one({"_id": "summary"}, {"completedAt": 1}) or {}
        # updatedAt lo escribe ingestion-worker: detecta cambios de voto, que no alteran el conteo
        latest = self.db.reviews_clean.find_one(
            {"updatedAt": {"$exists": True}}, {"_id": 0, "updatedAt": 1}, sort=[("updatedAt", -1)]
        )
        return Signature(
            summary.get("completedAt"),
            self.db.reviews_clean.count_documents({}),
            latest["updatedAt"] if latest else None,
        )

    def read_movies(self) -> list[dict]:
        fields = {"genres": 1, "cast": 1, "directors": 1, "plot": 1, "imdb": 1}
        return list(self.db.movies_clean.find({}, fields).sort("_id", 1))

    def read_reviews(self) -> list[dict]:
        fields = {"_id": 0, "user_id": 1, "movie_id": 1, "rating": 1}
        return list(self.db.reviews_clean.find({}, fields).sort("_id", 1))

    def seen_movies(self, user_id: str) -> set[str]:
        cursor = self.db.reviews_clean.find({"user_id": user_id}, {"_id": 0, "movie_id": 1})
        return {str(doc["movie_id"]) for doc in cursor}

    def load(self, signature: Signature) -> Snapshot | None:
        meta = self.db.recs_meta.find_one({"_id": META_ID})
        if not meta_matches(meta, signature):
            return None
        similar = {doc["_id"]: doc["ids"] for doc in self.db.recs_similar.find({})}
        users = {doc["_id"]: doc["ids"] for doc in self.db.recs_user.find({})}
        if not is_valid(meta, signature, len(similar), len(users)):
            return None
        return Snapshot(
            similar=similar,
            users=users,
            baseline=meta["baseline"],
            fingerprint=Signature.from_doc(meta["fingerprint"]),
            built_at=meta["builtAt"],
            metrics=meta.get("metrics", {}),
        )

    def _publish(self, name: str, documents: list[dict]) -> None:
        """Llena una colección temporal y la publica con un rename atómico."""
        temporary = f"{name}_tmp"
        self.db.drop_collection(temporary)
        self.db.create_collection(temporary)
        for start in range(0, len(documents), BATCH):
            self.db[temporary].insert_many(documents[start : start + BATCH], ordered=False)
        self.db[temporary].rename(name, dropTarget=True)

    def _publish_users(self, users: dict[str, list[str]]) -> None:
        self._publish("recs_user", [{"_id": k, "ids": v, "strategy": "svd"} for k, v in users.items()])

    def save_full(self, snapshot: Snapshot) -> None:
        # Sin metadatos, una caída a mitad de camino deja los artefactos inválidos
        self.db.recs_meta.delete_one({"_id": META_ID})
        self._publish("recs_similar", [{"_id": k, "ids": v} for k, v in snapshot.similar.items()])
        self._publish_users(snapshot.users)
        self.db.recs_meta.insert_one(meta_document(snapshot))

    def save_collaborative(self, snapshot: Snapshot) -> None:
        self._publish_users(snapshot.users)
        self.db.recs_meta.replace_one({"_id": META_ID}, meta_document(snapshot), upsert=True)
