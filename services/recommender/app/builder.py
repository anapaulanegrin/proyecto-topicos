"""Ciclo de vida: una única operación de conciliación ejecutada por un único hilo."""
import logging
import threading
import time
from dataclasses import replace

from app.baseline import compute_baseline
from app.collaborative import MIN_REVIEWS_CANDIDATE, recommend_users
from app.content import build_similar
from app.store import Signature, Snapshot, now

log = logging.getLogger("recommender.builder")

FIRST_RETRY_SECONDS = 5
MAX_RETRY_SECONDS = 60


def build_content(movies: list[dict]) -> tuple[dict, dict, dict]:
    """Devuelve (similares, baseline, métricas); solo depende del catálogo."""
    started = time.monotonic()
    baseline = compute_baseline(movies)
    similar, vocabulary = build_similar(movies, baseline.wr, baseline.c)
    summary = {
        "ids": baseline.ids,
        "C": baseline.c,
        "m": baseline.m,
        "eligible": len(baseline.wr),
        "excluded": baseline.excluded,
    }
    metrics = {"vocabulary": vocabulary, "contentSeconds": round(time.monotonic() - started, 2)}
    return similar, summary, metrics


def build_collaborative(reviews: list[dict]) -> tuple[dict, dict]:
    """Devuelve (recomendaciones por usuario, métricas)."""
    started = time.monotonic()
    users, candidates = recommend_users(reviews)
    metrics = {
        "candidates": candidates,
        "minReviews": MIN_REVIEWS_CANDIDATE,
        "collaborativeSeconds": round(time.monotonic() - started, 2),
    }
    return users, metrics


class Builder:
    def __init__(self, repository, interval_seconds: float, content=build_content, collaborative=build_collaborative):
        self.repository = repository
        self.interval = interval_seconds
        self.content = content
        self.collaborative = collaborative
        self.snapshot: Snapshot | None = None
        self.state = "waiting_catalog"
        self.retraining = False
        self.busy = False
        self.started = time.monotonic()
        self._wake = threading.Event()

    def notify(self) -> None:
        self._wake.set()

    def start(self) -> None:
        threading.Thread(target=self._run, name="builder", daemon=True).start()

    def _run(self) -> None:
        retry = FIRST_RETRY_SECONDS
        while True:
            self._wake.clear()
            self.busy = True
            try:
                self.reconcile()
                wait, retry = self.interval, FIRST_RETRY_SECONDS
            except Exception:
                log.exception("Falló la construcción; reintento en %s s", retry)
                self.state = "ready" if self.snapshot else "error"
                wait, retry = retry, min(retry * 2, MAX_RETRY_SECONDS)
            finally:
                self.busy = False
                self.retraining = False
            self._wake.wait(wait)

    def reconcile(self) -> str:
        """Lleva memoria, artefactos y system_state a coincidir con los datos. Idempotente.

        Devuelve la acción principal: waiting, full, loaded, retrained o current.
        """
        lifecycle = self.repository.lifecycle()
        if not lifecycle or lifecycle.get("curationCompleted") is not True:
            self.state = "waiting_catalog"
            log.info("Catálogo todavía sin curar: esperando catalog.cleaned")
            return "waiting"

        signature = self.repository.signature()
        action = "current"
        snapshot = self.snapshot
        if snapshot is None or snapshot.fingerprint.curation_completed_at != signature.curation_completed_at:
            loaded = self.repository.load(signature)
            if loaded is None:
                self._full_build(signature)
                action = "full"
            else:
                self.snapshot, self.state, action = loaded, "ready", "loaded"
                log.info(
                    "Artefactos cargados desde MongoDB sin entrenar: %d similares, %d usuarios (%.1f s desde el arranque)",
                    len(loaded.similar),
                    len(loaded.users),
                    time.monotonic() - self.started,
                )

        if self.snapshot.fingerprint != signature:
            self._retrain(signature)
            action = "retrained"
        elif action == "current":
            log.info("Fingerprint vigente: no hay nada que construir")

        if self.repository.set_ready():
            log.info("system_state -> READY (%.1f s desde el arranque)", time.monotonic() - self.started)
        return action

    def _full_build(self, signature: Signature) -> None:
        self.state = "building"
        if self.repository.set_indexing():
            log.warning("Sin artefactos utilizables con estado READY: se vuelve a INDEXING")
        log.info("Construcción completa iniciada (%d reseñas)", signature.reviews_count)
        started = time.monotonic()

        similar, baseline, content_metrics = self.content(self.repository.read_movies())
        log.info("Baseline y similares listos en %s s", content_metrics.get("contentSeconds"))
        users, user_metrics = self.collaborative(self.repository.read_reviews())
        log.info("SVD y recomendaciones por usuario listas en %s s", user_metrics.get("collaborativeSeconds"))

        snapshot = Snapshot(similar, users, baseline, signature, now(), {**content_metrics, **user_metrics})
        persist_started = time.monotonic()
        self.repository.save_full(snapshot)
        self.snapshot, self.state = snapshot, "ready"
        log.info(
            "Construcción completa persistida en %.1f s (persistencia %.1f s)",
            time.monotonic() - started,
            time.monotonic() - persist_started,
        )

    def _retrain(self, signature: Signature) -> None:
        self.retraining = True
        previous = self.snapshot.fingerprint
        log.info(
            "Reentrenamiento colaborativo: reseñas %s -> %s, último cambio %s -> %s",
            previous.reviews_count,
            signature.reviews_count,
            previous.reviews_max_updated_at,
            signature.reviews_max_updated_at,
        )
        started = time.monotonic()
        users, metrics = self.collaborative(self.repository.read_reviews())
        snapshot = replace(
            self.snapshot, users=users, fingerprint=signature, built_at=now(),
            metrics={**self.snapshot.metrics, **metrics},
        )
        self.repository.save_collaborative(snapshot)
        # Intercambio atómico: los requests ven la instantánea anterior o la nueva
        self.snapshot, self.state, self.retraining = snapshot, "ready", False
        log.info("Reentrenamiento terminado y persistido en %.1f s", time.monotonic() - started)
