from datetime import datetime

from app.store import Signature, Snapshot, is_valid, meta_document

CURATED = datetime(2026, 12, 5, 22, 4)


class FakeRepository:
    """Repositorio en memoria con la misma interfaz que usa el constructor."""

    def __init__(self, status="INDEXING", curated=True):
        self.state = {"status": status, "curationCompleted": curated}
        self.current = Signature(CURATED, 100, None)
        self.meta = None
        self.stored = None
        self.history = []

    def lifecycle(self):
        return dict(self.state)

    def _move(self, source, target):
        if self.state["status"] != source:
            return False
        self.state["status"] = target
        self.history.append(target)
        return True

    def set_ready(self):
        return self._move("INDEXING", "READY")

    def set_indexing(self):
        return self._move("READY", "INDEXING")

    def signature(self):
        return self.current

    def read_movies(self):
        return []

    def read_reviews(self):
        return []

    def load(self, signature):
        if self.stored is None:
            return None
        valid = is_valid(self.meta, signature, len(self.stored.similar), len(self.stored.users))
        return self.stored if valid else None

    def _save(self, snapshot: Snapshot, kind):
        self.history.append(kind)
        self.stored, self.meta = snapshot, meta_document(snapshot)

    def save_full(self, snapshot):
        self._save(snapshot, "save_full")

    def save_collaborative(self, snapshot):
        self._save(snapshot, "save_collaborative")
