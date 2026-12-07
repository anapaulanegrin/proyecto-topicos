"""Latencia de los endpoints del recomendador, medida dentro de la red interna.

Uso (desde la raíz del repositorio, con el servicio levantado):
  docker compose exec -T recommender python - < scripts/bench_recommender.py
"""
import json
import random
import time
import urllib.request

from app.config import load_config
from app.db import connect

BASE = "http://127.0.0.1:8000"
REQUESTS = 1000
BUDGET_MS = 100


def get(path):
    started = time.perf_counter()
    with urllib.request.urlopen(BASE + path, timeout=5) as response:
        body = json.load(response)
    return (time.perf_counter() - started) * 1000, body


def measure(name, paths):
    latencies, empty = [], 0
    for path in paths:
        elapsed, body = get(path)
        latencies.append(elapsed)
        empty += not body["movie_ids"]
    latencies.sort()
    p50, p95, p99 = (latencies[int(len(latencies) * q) - 1] for q in (0.50, 0.95, 0.99))
    verdict = "OK" if p95 < BUDGET_MS else "FUERA DE PRESUPUESTO"
    print(f"{name}: n={len(latencies)} p50={p50:.1f} ms p95={p95:.1f} ms p99={p99:.1f} ms "
          f"max={latencies[-1]:.1f} ms vacías={empty} -> {verdict}", flush=True)


def main():
    db = connect(load_config().mongo_uri)
    rng = random.Random(42)
    users = sorted(u for u in db.reviews_clean.distinct("user_id") if u)
    movies = [str(doc["_id"]) for doc in db.movies_clean.find({}, {"_id": 1})]
    print(json.dumps(get("/health")[1]))
    measure("usuario", [f"/recommendations/user/{rng.choice(users)}?limit=30" for _ in range(REQUESTS)])
    measure("similares", [f"/recommendations/similar/{rng.choice(movies)}?limit=30" for _ in range(REQUESTS)])
    print(json.dumps(get("/health")[1]))


main()
