"""Nivel 3: filtrado colaborativo (SVD de scikit-surprise)."""
import numpy as np
import pandas as pd
from surprise import SVD, Dataset, Reader

SVD_PARAMS = {"n_factors": 100, "n_epochs": 40, "reg_all": 0.02}
RANDOM_STATE = 42
# Fracción del sesgo de la película que se resta solo para ordenar (ver docs/recommender-evaluation.md)
RANKING_BIAS_PENALTY = 0.5
MIN_REVIEWS_CANDIDATE = 10
TOP_N = 30


def named_ratings(reviews: list[dict]) -> pd.DataFrame:
    """Ternas (user, movie, rating) sin reseñas anónimas, en el orden recibido."""
    rows = [
        (review["user_id"], str(review["movie_id"]), review["rating"])
        for review in reviews
        if review.get("user_id")
    ]
    return pd.DataFrame(rows, columns=["user", "movie", "rating"])


def fit_svd(ratings: pd.DataFrame, params: dict = SVD_PARAMS) -> SVD:
    data = Dataset.load_from_df(ratings, Reader(rating_scale=(1, 5)))
    model = SVD(random_state=RANDOM_STATE, **params)
    model.fit(data.build_full_trainset())
    return model


def candidate_movies(ratings: pd.DataFrame, min_reviews: int = MIN_REVIEWS_CANDIDATE) -> list[str]:
    counts = ratings.groupby("movie").size()
    return sorted(counts[counts >= min_reviews].index)


def score_matrix(
    model: SVD, candidates: list[str], bias_penalty: float = RANKING_BIAS_PENALTY
) -> tuple[list[str], list[str], np.ndarray]:
    """Puntaje de ranking sin recortar: mu + bu + (1 - penalty)·bi + pu·qi.

    Con penalty 0 es la predicción del SVD. Restar parte del sesgo de la película evita
    que las mismas pocas películas populares encabecen las listas de todos los usuarios.
    """
    trainset = model.trainset
    known = [movie for movie in candidates if movie in trainset._raw2inner_id_items]
    inner = np.array([trainset.to_inner_iid(movie) for movie in known], dtype=int)
    users = [trainset.to_raw_uid(u) for u in range(trainset.n_users)]
    scores = (
        trainset.global_mean
        + model.bu[:, None]
        + (1 - bias_penalty) * model.bi[inner][None, :]
        + model.pu @ model.qi[inner].T
    )
    return users, known, scores


def top_unseen(
    users: list[str], movies: list[str], scores: np.ndarray, seen: dict[str, set], top_n: int = TOP_N
) -> dict[str, list[str]]:
    column = {movie: index for index, movie in enumerate(movies)}
    masked = scores.copy()
    for row, user in enumerate(users):
        masked[row, [column[m] for m in seen.get(user, ()) if m in column]] = -np.inf
    order = np.argsort(-masked, axis=1, kind="stable")[:, :top_n]
    return {
        user: [movies[j] for j in order[row] if masked[row, j] > -np.inf]
        for row, user in enumerate(users)
    }


def seen_by_user(ratings: pd.DataFrame) -> dict[str, set]:
    return ratings.groupby("user")["movie"].agg(set).to_dict()


def recommend_users(
    reviews: list[dict], min_reviews: int = MIN_REVIEWS_CANDIDATE
) -> tuple[dict[str, list[str]], int]:
    """Devuelve {user_id: [Top-30 no vistas]} y la cantidad de candidatas."""
    ratings = named_ratings(reviews)
    if ratings.empty:
        return {}, 0
    model = fit_svd(ratings)
    users, movies, scores = score_matrix(model, candidate_movies(ratings, min_reviews))
    return top_unseen(users, movies, scores, seen_by_user(ratings)), len(movies)
