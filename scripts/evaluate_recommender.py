"""Evaluación offline del filtrado colaborativo. No corre en el arranque.

Uso (desde la raíz del repositorio):
  docker compose run --rm --no-deps -T recommender python - < scripts/evaluate_recommender.py > docs/recommender-evaluation.md

1. Separa un 20 % de prueba que no interviene en ninguna elección.
2. Sobre el 80 % restante evalúa una grilla de SVD con validación cruzada de 5 particiones
   (RMSE, MAE, cobertura y solapamiento del Top-12) contra media global + sesgos.
3. Elige la configuración de mayor cobertura cuyo RMSE no sea peor que el del baseline.
4. Si esa configuración no alcanza el mínimo de variedad, evalúa (también solo sobre el
   entrenamiento) restar una fracción del sesgo de la película al puntaje de ranking y
   toma la menor fracción que lo alcance.
5. Recién entonces mide sobre el 20 % de prueba.
"""
import itertools
import random
import sys

import numpy as np
from surprise import BaselineOnly, Dataset, Reader
from surprise.model_selection import KFold

from app.collaborative import (
    MIN_REVIEWS_CANDIDATE,
    RANDOM_STATE,
    RANKING_BIAS_PENALTY,
    SVD_PARAMS,
    candidate_movies,
    fit_svd,
    named_ratings,
    score_matrix,
    seen_by_user,
    top_unseen,
)
from app.config import load_config
from app.db import connect

GRID = {"n_factors": (20, 50, 100), "n_epochs": (20, 30, 40), "reg_all": (0.02, 0.05, 0.1)}
TOP = 12
PAIRS = 20_000
FOLDS = 5
PENALTIES = (0.0, 0.25, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0)
RELEVANT_RATING = 4
# Mínimo razonable, fijado antes de mirar la grilla
MIN_COVERAGE = 0.30
MAX_JACCARD = 0.10


def log(message):
    print(message, file=sys.stderr, flush=True)


def errors(pairs):
    diff = np.array([truth - estimate for truth, estimate in pairs])
    return float(np.sqrt(np.mean(diff**2))), float(np.mean(np.abs(diff)))


def baseline_model(frame):
    model = BaselineOnly(verbose=False)
    model.fit(Dataset.load_from_df(frame, Reader(rating_scale=(1, 5))).build_full_trainset())
    return model


def predict_errors(model, frame):
    return errors((r, model.predict(u, i).est) for u, i, r in frame.itertuples(index=False))


def folds(frame):
    indices = np.arange(len(frame))
    np.random.RandomState(RANDOM_STATE).shuffle(indices)
    for fold in np.array_split(indices, FOLDS):
        held = np.zeros(len(frame), dtype=bool)
        held[fold] = True
        yield frame[~held], frame[held]


def cross_validate(frame, fit):
    return np.mean([predict_errors(fit(train), held) for train, held in folds(frame)], axis=0)


def ranking_quality(recommendations, fit_frame, held, candidates):
    """recall@12 de las calificaciones >= 4 retenidas y media observada de lo recomendado."""
    pool = set(candidates)
    positives = held[(held.rating >= RELEVANT_RATING) & held.movie.isin(pool)]
    hits = sum(movie in recommendations.get(user, ()) for user, movie in zip(positives.user, positives.movie))
    means = fit_frame.groupby("movie").rating.mean().to_dict()
    observed = np.mean([means[movie] for ids in recommendations.values() for movie in ids])
    return hits / len(positives), float(observed)


def ranking_metrics(model, penalty, fit_frame, held, candidates):
    lists = top12(model, candidates, seen_by_user(fit_frame), penalty)
    distinct, coverage, jaccard = diversity(lists, len(candidates))
    recall, observed = ranking_quality(lists, fit_frame, held, candidates)
    return distinct, coverage, jaccard, recall, observed


def penalty_study(train, candidates, params):
    per_fold = []
    for fit_frame, held in folds(train):
        model = fit_svd(fit_frame, params)
        per_fold.append([ranking_metrics(model, p, fit_frame, held, candidates) for p in PENALTIES])
    return dict(zip(PENALTIES, np.mean(per_fold, axis=0)))


def meets_minimum(coverage, jaccard):
    return coverage >= MIN_COVERAGE and jaccard <= MAX_JACCARD


def diversity(recommendations, candidates):
    lists = [set(ids) for ids in recommendations.values()]
    distinct = len(set().union(*lists))
    rng = random.Random(RANDOM_STATE)
    overlaps = []
    for _ in range(PAIRS):
        a, b = rng.sample(lists, 2)
        overlaps.append(len(a & b) / len(a | b))
    return distinct, distinct / candidates, float(np.mean(overlaps))


def top12(model, candidates, seen, penalty=0.0):
    users, movies, scores = score_matrix(model, candidates, penalty)
    return top_unseen(users, movies, scores, seen, TOP)


def main():
    db = connect(load_config().mongo_uri)
    reviews = list(db.reviews_clean.find({}, {"_id": 0, "user_id": 1, "movie_id": 1, "rating": 1}).sort("_id", 1))
    ratings = named_ratings(reviews)
    # Las candidatas dependen solo de cantidades, no de calificaciones
    candidates = candidate_movies(ratings)

    shuffled = ratings.sample(frac=1, random_state=RANDOM_STATE)
    cut = int(round(len(shuffled) * 0.8))
    train, test = shuffled.iloc[:cut].sort_index(), shuffled.iloc[cut:].sort_index()
    seen = seen_by_user(train)

    base_rmse, base_mae = cross_validate(train, baseline_model)
    base_lists = top12_baseline(baseline_model(train), candidates, seen)
    base_distinct, base_coverage, base_jaccard = diversity(base_lists, len(candidates))

    rows = []
    for values in itertools.product(*GRID.values()):
        params = dict(zip(GRID, values))
        rmse, mae = cross_validate(train, lambda frame: fit_svd(frame, params))
        distinct, coverage, jaccard = diversity(top12(fit_svd(train, params), candidates, seen), len(candidates))
        rows.append({"params": params, "rmse": rmse, "mae": mae, "distinct": distinct,
                     "coverage": coverage, "jaccard": jaccard})
        log(f"{params} rmse={rmse:.4f} mae={mae:.4f} distinct={distinct} jaccard={jaccard:.3f}")

    eligible = [row for row in rows if row["rmse"] <= base_rmse]
    chosen = max(eligible, key=lambda row: (row["distinct"], -row["rmse"]))
    reasonable = meets_minimum(chosen["coverage"], chosen["jaccard"])

    study, penalty = {}, 0.0
    if not reasonable:
        study = penalty_study(train, candidates, chosen["params"])
        passing = [p for p, (_, coverage, jaccard, _, _) in study.items() if meets_minimum(coverage, jaccard)]
        penalty = min(passing) if passing else max(study, key=lambda p: study[p][1])
        log(f"penalizaciones: { {p: [round(float(v), 4) for v in values] for p, values in study.items()} }")

    final_svd = fit_svd(train, chosen["params"])
    test_rows = [
        ("Media global", errors((r, train.rating.mean()) for r in test.rating)),
        ("Media global + sesgos (`BaselineOnly`)", predict_errors(baseline_model(train), test)),
        (f"SVD {describe(chosen['params'])}", predict_errors(final_svd, test)),
    ]
    ranking_rows = [(p, ranking_metrics(final_svd, p, train, test, candidates)) for p in sorted({0.0, penalty})]
    served = diversity(
        top12(fit_svd(ratings, chosen["params"]), candidates, seen_by_user(ratings), penalty), len(candidates)
    )

    print("# Evaluación del filtrado colaborativo\n")
    print("Generado por `scripts/evaluate_recommender.py`.\n")
    print(f"- Reseñas con usuario: {len(ratings)} ({len(train)} de entrenamiento, {len(test)} de prueba), "
          f"{ratings.user.nunique()} usuarios.")
    print(f"- Películas candidatas (al menos {MIN_REVIEWS_CANDIDATE} reseñas): {len(candidates)}.")
    print(f"- Cobertura: películas distintas en el Top-{TOP} de todos los usuarios, sobre las candidatas.")
    print(f"- Jaccard: solapamiento medio del Top-{TOP} entre {PAIRS} pares de usuarios al azar.")
    print(f"- Mínimo razonable: cobertura ≥ {MIN_COVERAGE:.0%} y Jaccard ≤ {MAX_JACCARD:.2f}.\n")
    print(f"## Grilla (solo sobre el 80 % de entrenamiento, validación cruzada de {FOLDS} particiones)\n")
    print("| Factores | Épocas | Reg. | RMSE | MAE | ¿RMSE ≤ baseline? | Distintas | Cobertura | Jaccard |")
    print("| ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: |")
    print(f"| – | – | – | {base_rmse:.4f} | {base_mae:.4f} | referencia (media + sesgos) | {base_distinct} | "
          f"{base_coverage:.1%} | {base_jaccard:.3f} |")
    for row in sorted(rows, key=lambda row: -row["distinct"]):
        p = row["params"]
        mark = "**elegida**" if row is chosen else ("sí" if row["rmse"] <= base_rmse else "no")
        print(f"| {p['n_factors']} | {p['n_epochs']} | {p['reg_all']} | {row['rmse']:.4f} | {row['mae']:.4f} | "
              f"{mark} | {row['distinct']} | {row['coverage']:.1%} | {row['jaccard']:.3f} |")
    print(f"\nElegida: SVD {describe(chosen['params'])}. "
          f"{'Alcanza' if reasonable else 'NO alcanza'} el mínimo razonable de variedad.")
    if study:
        print("\n## Re-ranking del Top-N (validación cruzada sobre el 80 % de entrenamiento)\n")
        print("Puntaje de ranking: `mu + bu + (1 - λ)·bi + pu·qi`. No cambia las predicciones, "
              "así que RMSE y MAE no se ven afectados. Cada partición ajusta con 4/5 del entrenamiento.\n")
        print("| λ | Distintas | Cobertura | Jaccard | recall@12 (rating ≥ 4) | Media observada de lo recomendado |")
        print("| :--- | ---: | ---: | ---: | ---: | ---: |")
        for p, (distinct, coverage, jaccard, recall, observed) in study.items():
            label = f"**{p} (elegida)**" if p == penalty else str(p)
            print(f"| {label} | {distinct:.0f} | {coverage:.1%} | {jaccard:.3f} | {recall:.2%} | {observed:.3f} |")
    if chosen["params"] != SVD_PARAMS or penalty != RANKING_BIAS_PENALTY:
        print(f"\n**Atención:** el servicio usa {describe(SVD_PARAMS)} y λ = {RANKING_BIAS_PENALTY}.")
    print("\n## Resultado final sobre el 20 % de prueba (no usado para elegir)\n")
    print("| Modelo | RMSE | MAE |")
    print("| :--- | ---: | ---: |")
    for name, (rmse, mae) in test_rows:
        print(f"| {name} | {rmse:.4f} | {mae:.4f} |")
    print("\n| Ranking sobre el 20 % de prueba | Distintas | Cobertura | Jaccard | recall@12 | Media observada |")
    print("| :--- | ---: | ---: | ---: | ---: | ---: |")
    for p, (distinct, coverage, jaccard, recall, observed) in ranking_rows:
        print(f"| λ = {p} | {distinct} | {coverage:.1%} | {jaccard:.3f} | {recall:.2%} | {observed:.3f} |")
    print(f"\nModelo servido (ajustado con el 100 %, λ = {penalty}): {served[0]} películas distintas en el Top-{TOP} "
          f"({served[1]:.1%} de las candidatas), Jaccard medio {served[2]:.3f}.")


def describe(params):
    return f"`n_factors={params['n_factors']}, n_epochs={params['n_epochs']}, reg_all={params['reg_all']}`"


def top12_baseline(model, candidates, seen):
    trainset = model.trainset
    known = [movie for movie in candidates if movie in trainset._raw2inner_id_items]
    inner = [trainset.to_inner_iid(movie) for movie in known]
    users = [trainset.to_raw_uid(u) for u in range(trainset.n_users)]
    scores = trainset.global_mean + model.bu[:, None] + model.bi[inner][None, :]
    return top_unseen(users, known, scores, seen, TOP)


main()
