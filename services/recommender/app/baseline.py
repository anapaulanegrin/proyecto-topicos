"""Nivel 0: ranking ponderado de IMDb (Weighted Rating)."""
import math
from dataclasses import dataclass

import numpy as np

VOTES_PERCENTILE = 85
# Mayor que el máximo de reseñas por usuario, para que tras filtrar lo visto queden al menos 30
BASELINE_POOL = 200


@dataclass(frozen=True)
class Baseline:
    ids: list[str]
    wr: dict[str, float]
    c: float
    m: float
    excluded: int


def _number(value) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def compute_baseline(movies: list[dict]) -> Baseline:
    eligible = []
    for movie in movies:
        imdb = movie.get("imdb") or {}
        rating, votes = _number(imdb.get("rating")), _number(imdb.get("votes"))
        if rating is not None and votes is not None and votes > 0:
            eligible.append((str(movie["_id"]), rating, votes))

    if not eligible:
        return Baseline(ids=[], wr={}, c=0.0, m=0.0, excluded=len(movies))

    ratings = np.array([r for _, r, _ in eligible])
    votes = np.array([v for _, _, v in eligible])
    c = float(ratings.mean())
    m = float(np.percentile(votes, VOTES_PERCENTILE))
    scores = votes / (votes + m) * ratings + m / (votes + m) * c

    wr = {movie_id: float(score) for (movie_id, _, _), score in zip(eligible, scores)}
    ranked = sorted(eligible, key=lambda item: (-wr[item[0]], -item[2], item[0]))
    return Baseline(
        ids=[movie_id for movie_id, _, _ in ranked[:BASELINE_POOL]],
        wr=wr,
        c=c,
        m=m,
        excluded=len(movies) - len(eligible),
    )
