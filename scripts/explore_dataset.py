"""
Laboratorio Analítico: Exploración del Dataset Crudo (DCIC-Flix26)
Ejecutable directamente con: python scripts/explore_dataset.py
"""
import json
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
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


# 3. CONTEOS ESPERADOS TRAS LAS REGLAS R1-R8 DEL AGENTE DE CURACIÓN
# Implementación independiente de services/curation-agent, usada para verificarlo.
SPAM_COMMENTS = {
    "...", "n/a", "???", "1234", "none", "ok", "no comment", "idk",
    "asdf", "movie", "asdfghjkl", "test",
}
LAST_YEAR = datetime.now(timezone.utc).year + 1


def parse_year(raw):
    if not isinstance(raw, (str, int, float)):
        return None
    for match in re.findall(r"(?<!\d)\d{4}(?!\d)", str(raw)):
        if 1870 <= int(match) <= LAST_YEAR:
            return int(match)
    return None


def parse_runtime(raw):
    minutes = None
    if isinstance(raw, (int, float)):
        minutes = int(raw)
    elif isinstance(raw, str):
        hours = re.fullmatch(r"\s*(\d+)\s*h\s*(\d+)\s*m(?:in)?\s*", raw, re.IGNORECASE)
        if hours:
            minutes = int(hours[1]) * 60 + int(hours[2])
        elif first := re.search(r"-?\d+", raw):
            minutes = int(first[0])
    return minutes if minutes is not None and minutes > 0 else None


def parse_genres(raw):
    items = raw if isinstance(raw, list) else [raw]
    parts = (p.strip() for i in items if isinstance(i, str) for p in re.split(r"[,/|]", i))
    return list(dict.fromkeys(p for p in parts if p))


def parse_imdb_rating(raw):
    if isinstance(raw, str) and not re.fullmatch(r"\s*-?\d+(\.\d+)?\s*", raw):
        return None
    if not isinstance(raw, (str, int, float)):
        return None
    rating = float(raw)
    return rating if 0 <= rating <= 10 else None


def parse_imdb_votes(raw):
    if isinstance(raw, int):
        return raw if raw >= 0 else None
    if isinstance(raw, str) and re.fullmatch(r"\s*(\d{1,3}(,\d{3})+|\d+)\s*", raw):
        return int(raw.replace(",", ""))
    return None


def parse_date(raw):
    """Devuelve (datetime | None, tipo)."""
    if isinstance(raw, dict) and "$date" in raw:
        return datetime.fromisoformat(raw["$date"].replace("Z", "+00:00")), "date"
    if isinstance(raw, int) and len(str(raw)) == 13:
        return datetime.fromtimestamp(raw / 1000, timezone.utc), "epoch"
    if not isinstance(raw, str):
        return None, "invalid"
    text = raw.strip()
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}:\d{2}(\.\d+)?Z?)?", text):
            parsed = datetime.fromisoformat(text[:19]).replace(tzinfo=timezone.utc)
            return parsed, "iso"
        if slash := re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", text):
            first, second, year = (int(g) for g in slash.groups())
            day, month = (second, first) if second > 12 else (first, second)
            kind = "ambiguous" if first <= 12 and second <= 12 else "slash"
            return datetime(year, month, day, tzinfo=timezone.utc), kind
    except ValueError:
        pass
    return None, "invalid"


def is_filled(value):
    return value not in (None, "", [], {})


def votes_or_minus_one(movie):
    count = (movie.get("imdb") or {}).get("votes")
    return -1 if count is None else count


def changed(raw, clean):
    """Un campo ausente que queda en null no es una corrección."""
    return raw is not None and raw != clean


metrics = Counter()
extra = Counter()
groups = defaultdict(list)

with open(movies_path, "r", encoding="utf-8") as f:
    for line in f:
        raw = json.loads(line)
        movie = dict(raw)
        movie["title"] = " ".join(raw.get("title", "").split())
        movie["year"] = parse_year(raw.get("year"))
        movie["runtime"] = parse_runtime(raw.get("runtime"))
        movie["genres"] = parse_genres(raw.get("genres"))
        metrics["yearsNormalized"] += changed(raw.get("year"), movie["year"])
        metrics["runtimesFixed"] += changed(raw.get("runtime"), movie["runtime"])
        metrics["genresNormalized"] += changed(raw.get("genres"), movie["genres"])
        metrics["titlesTrimmed"] += changed(raw.get("title"), movie["title"])
        if imdb := raw.get("imdb"):
            movie["imdb"] = {
                **imdb,
                "rating": parse_imdb_rating(imdb.get("rating")),
                "votes": parse_imdb_votes(imdb.get("votes")),
            }
            metrics["imdbRatingsFixed"] += changed(imdb.get("rating"), movie["imdb"]["rating"])
            extra["imdbVotesNormalized"] += changed(imdb.get("votes"), movie["imdb"]["votes"])
        decomposed = unicodedata.normalize("NFD", movie["title"])
        title_key = "".join(c for c in decomposed if unicodedata.category(c) != "Mn").lower()
        groups[(title_key, movie["year"])].append(movie)

id_map = {}
movies_final = 0
for group in groups.values():
    by_imdb = defaultdict(list)
    without_id = []
    for movie in group:
        imdb_id = str((movie.get("imdb") or {}).get("id", "")).strip()
        if imdb_id.isdigit() and int(imdb_id) > 0:
            by_imdb[int(imdb_id)].append(movie)
        else:
            without_id.append(movie)
    subgroups = list(by_imdb.values())
    if len(subgroups) == 1:
        subgroups[0].extend(without_id)
    else:
        subgroups.extend([m] for m in without_id)
    for duplicates in subgroups:
        winner = min(
            duplicates,
            key=lambda m: (
                -sum(is_filled(v) for k, v in m.items() if k != "_id"),
                -votes_or_minus_one(m),
                m["_id"]["$oid"],
            ),
        )
        movies_final += 1
        metrics["moviesDeduplicated"] += len(duplicates) - 1
        for movie in duplicates:
            id_map[movie["_id"]["$oid"]] = winner["_id"]["$oid"]

comment_counts = Counter()
survivors = []
votes = {}

with open(reviews_path, "r", encoding="utf-8") as f:
    for line in f:
        review = json.loads(line)
        comment = review.get("comment", "").strip().lower()
        comment_counts[comment] += 1
        if comment == "" or comment in SPAM_COMMENTS:
            metrics["spamReviewsPurged"] += 1
            continue
        date, kind = parse_date(review.get("date"))
        if review.get("date") is not None and kind != "date":
            metrics["datesNormalized"] += 1
            extra["datesAmbiguous"] += kind == "ambiguous"
            extra["datesUnparseable"] += kind == "invalid"
        original_id = review["movie_id"]["$oid"]
        if original_id not in id_map:
            metrics["orphanReviewsRemoved"] += 1
            continue
        extra["reviewsRemapped"] += id_map[original_id] != original_id
        if review.get("user_id") == "usr_0000":
            review["user_id"] = ""
            extra["usersAnonymized"] += 1
        review["order"] = (date.timestamp() if date else float("-inf"), review["_id"]["$oid"])
        if not review.get("user_id"):
            survivors.append(review)
            continue
        key = (review["user_id"], id_map[original_id])
        if key in votes:
            metrics["duplicateVotesResolved"] += 1
        if key not in votes or review["order"] > votes[key]["order"]:
            votes[key] = review

survivors.extend(votes.values())
to_impute = []
anonymous_by_movie = Counter(
    id_map[r["movie_id"]["$oid"]] for r in survivors if not r.get("user_id")
)
for review in survivors:
    rating = review.get("rating")
    if type(rating) is int and 1 <= rating <= 5:
        continue
    if isinstance(rating, str) and re.fullmatch(r"\s*[1-5]\s*", rating):
        extra["ratingsCastFromString"] += 1
    else:
        to_impute.append(review)

repeated = [(text, n) for text, n in comment_counts.most_common() if n > 50]
short = [(text, n) for text, n in repeated if len(text) <= 20]

print("\n3. CONTEOS ESPERADOS POST-REGLAS (R1-R8):")
print(f" - Comentarios exactos repetidos más de 50 veces: {len(repeated)}")
print(f"   De ellos, reseñas redactadas (más de 20 caracteres): {len(repeated) - len(short)}")
for text, n in short:
    verdict = "spam" if text == "" or text in SPAM_COMMENTS else "opinión (se conserva)"
    print(f"   {text!r:<14} {n:>5}  {verdict}")
print(f" - moviesFinal: {movies_final}")
for name in (
    "moviesDeduplicated", "yearsNormalized", "runtimesFixed", "genresNormalized",
    "imdbRatingsFixed", "titlesTrimmed", "spamReviewsPurged", "datesNormalized",
    "orphanReviewsRemoved", "duplicateVotesResolved",
):
    print(f" - {name}: {metrics[name]}")
for name in (
    "imdbVotesNormalized", "reviewsRemapped", "datesAmbiguous", "datesUnparseable",
    "ratingsCastFromString", "usersAnonymized",
):
    print(f" - extra.{name}: {extra[name]}")
print(f" - Reseñas anónimas (con todo imputado): {sum(anonymous_by_movie.values())}")
print(f" - Películas con más de una reseña anónima: {sum(n > 1 for n in anonymous_by_movie.values())}")
print(f" - Reseñas a imputar con Gemini: {len(to_impute)}")
print(f" - reviewsFinal con todo imputado: {len(survivors)}")
print(f" - reviewsFinal sin GEMINI_API_KEY: {len(survivors) - len(to_impute)}")

print("=" * 60)
print("Análisis completado con éxito.")
