"""
Laboratorio Analítico: Exploración del Dataset Crudo (DCIC-Flix26)
Ejecutable directamente con: python scripts/explore_dataset.py
"""
import json
from collections import Counter, defaultdict
from pathlib import Path

# Localización dinámica de dataset
current = Path.cwd()
if (current / "dataset").exists():
    dataset_dir = current / "dataset"
elif (current.parent / "dataset").exists():
    dataset_dir = current.parent / "dataset"
else:
    dataset_dir = next(
        (p / "dataset" for p in current.parents if (p / "dataset").exists()),
        Path("dataset"),
    )

movies_path = dataset_dir / "movies.json" / "movies.json"
if not movies_path.exists():
    movies_path = dataset_dir / "movies.json"

reviews_path = dataset_dir / "reviews.json" / "reviews.json"
if not reviews_path.exists():
    reviews_path = dataset_dir / "reviews.json"

print("=" * 60)
print("EXPLORACIÓN DEL DATASET CRUDO DCIC-FLIX26")
print("=" * 60)
print(f"Directorio dataset: {dataset_dir}")
print(f"Movies:  {movies_path} (Existe: {movies_path.exists()})")
print(f"Reviews: {reviews_path} (Existe: {reviews_path.exists()})")
print("=" * 60)

# 1. ANÁLISIS MOVIES
movies_total = 0
runtime_issues = []
year_issues = []
genres_issues = []
imdb_issues = []
title_trim_needed = 0
movies_by_key = defaultdict(list)

with open(movies_path, "r", encoding="utf-8") as f:
    for line in f:
        movies_total += 1
        m = json.loads(line)
        mid = m.get("_id", {}).get("$oid", str(m.get("_id")))
        title = m.get("title", "")
        year = m.get("year")

        if title != title.strip():
            title_trim_needed += 1

        key = f"{title.strip().lower()}_{str(year).strip()}"
        movies_by_key[key].append(mid)

        rt = m.get("runtime")
        if rt is not None:
            if isinstance(rt, str) or (isinstance(rt, (int, float)) and rt <= 0):
                runtime_issues.append((title, rt))

        if year is not None:
            if isinstance(year, str) or (
                isinstance(year, int) and (year < 1850 or year > 2030)
            ):
                year_issues.append((title, year))

        g = m.get("genres")
        if isinstance(g, str):
            genres_issues.append((title, g))

        imdb = m.get("imdb", {})
        if isinstance(imdb, dict):
            ir = imdb.get("rating")
            if isinstance(ir, str):
                imdb_issues.append((title, ir))

duplicates = {k: v for k, v in movies_by_key.items() if len(v) > 1}

print("\n1. RESULTADOS DE PELÍCULAS (movies.json):")
print(f" - Total documentos: {movies_total}")
print(f" - Runtimes inválidos / corruptos: {len(runtime_issues)}")
print(f" - Años inválidos / corruptos: {len(year_issues)}")
print(f" - Géneros como string (sin normalizar a array): {len(genres_issues)}")
print(f" - IMDb ratings como string o vacío: {len(imdb_issues)}")
print(f" - Títulos con espacios excedentes: {title_trim_needed}")
print(f" - Grupos de duplicados exactos (título + año): {len(duplicates)}")

print("\n   Muestras en movies:")
print("   - Runtimes:", runtime_issues[:5])
print("   - Años:", year_issues[:5])
print("   - Géneros string:", genres_issues[:5])
print("   - IMDb string:", imdb_issues[:5])

# 2. ANÁLISIS REVIEWS
reviews_total = 0
rating_null_count = 0
rating_string_count = 0
rating_out_of_bounds = []
comment_spam = []
date_strings = []
user_movie_pairs = defaultdict(int)

with open(reviews_path, "r", encoding="utf-8") as f:
    for line in f:
        reviews_total += 1
        r = json.loads(line)
        user_id = r.get("user_id")
        movie_id = r.get("movie_id", {}).get("$oid", str(r.get("movie_id")))
        user_movie_pairs[(user_id, movie_id)] += 1

        rating = r.get("rating")
        if rating is None:
            rating_null_count += 1
        elif isinstance(rating, str):
            rating_string_count += 1
        elif isinstance(rating, (int, float)):
            if rating < 1 or rating > 5:
                rating_out_of_bounds.append((user_id, rating))

        c = str(r.get("comment", "")).strip().lower()
        if c in ["", "ok", "none", "null", "...", "test", "na", "n/a"] or len(c) < 3:
            comment_spam.append(c)

        d = r.get("date")
        if isinstance(d, str):
            date_strings.append(d)

duplicate_user_votes = {k: v for k, v in user_movie_pairs.items() if v > 1}

print("\n2. RESULTADOS DE RESEÑAS (reviews.json):")
print(f" - Total documentos: {reviews_total}")
print(f" - Ratings nulos (a imputar con Gemini en Fase 3): {rating_null_count}")
print(f" - Ratings como string: {rating_string_count}")
print(f" - Ratings fuera de rango 1..5: {len(rating_out_of_bounds)}")
print(f" - Comentarios spam / vacíos: {len(comment_spam)}")
print(f" - Fechas representadas como string: {len(date_strings)}")
print(f" - Votos colisionados (mismo usuario y película): {len(duplicate_user_votes)}")

print("\n   Muestras en reviews:")
print("   - Ratings fuera de rango:", rating_out_of_bounds[:5])
print("   - Fechas string (top 5):", Counter(date_strings).most_common(5))
print("   - Comentarios spam (top 5):", Counter(comment_spam).most_common(5))

print("=" * 60)
print("Análisis completado con éxito.")
