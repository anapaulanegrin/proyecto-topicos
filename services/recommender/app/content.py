"""Niveles 1 y 2: similares por contenido (retrieval TF-IDF + re-ranking con WR)."""
import re
import unicodedata

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

MIN_DF = 2
MAX_FEATURES = 60_000
BLOCK_SIZE = 500
CANDIDATES = 40
TOP_N = 30


def name_token(value: str) -> str:
    """'Todd Phillips' -> 'toddphillips', 'Sci-Fi' -> 'scifi'."""
    decomposed = unicodedata.normalize("NFKD", value.lower())
    return "".join(ch for ch in decomposed if ch.isalnum())


def soup(movie: dict) -> str:
    tokens = [
        name_token(str(value))
        for field in ("directors", "cast", "genres")
        for value in (movie.get(field) or [])
    ]
    return " ".join([*tokens, movie.get("plot") or ""])


def build_similar(
    movies: list[dict], wr: dict[str, float], c: float, block_size: int = BLOCK_SIZE
) -> tuple[dict[str, list[str]], int]:
    """Devuelve {movie_id: [similares]} y el tamaño del vocabulario."""
    ids = [str(movie["_id"]) for movie in movies]
    vectorizer = TfidfVectorizer(
        ngram_range=(1, 2),
        stop_words="english",
        min_df=MIN_DF,
        max_features=MAX_FEATURES,
        dtype=np.float32,
    )
    matrix = vectorizer.fit_transform([soup(movie) for movie in movies]).tocsr()
    transposed = matrix.T.tocsc()
    # Sin WR se pondera con C, que es lo que da la fórmula con cero votos
    weight = np.array([wr.get(movie_id, c) for movie_id in ids], dtype=np.float32) / 10

    total = len(ids)
    keep = min(CANDIDATES, total - 1)
    similar: dict[str, list[str]] = {}
    for start in range(0, total, block_size):
        # Vectores normalizados L2: el producto punto es el coseno
        block = (matrix[start : start + block_size] @ transposed).toarray()
        rows = np.arange(block.shape[0])
        block[rows, start + rows] = -1
        candidates = np.argpartition(block, -keep, axis=1)[:, -keep:] if keep else block[:, :0].astype(int)
        for row in rows:
            found = candidates[row]
            found = found[block[row, found] > 0]
            hybrid = block[row, found] * weight[found]
            order = np.lexsort((found, -hybrid))[:TOP_N]
            similar[ids[start + row]] = [ids[j] for j in found[order]]
    return similar, len(vectorizer.vocabulary_)
