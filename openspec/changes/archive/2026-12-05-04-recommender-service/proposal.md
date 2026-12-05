## Why

La Fase 3 deja el catálogo curado (19.155 películas, 59.277 reseñas), `system_state` en `INDEXING` y el evento `catalog.cleaned` en la cola, pero nadie lo consume: el sistema nunca llega a `READY`, las recomendaciones devuelven `[]` y `submitReview` sigue bloqueado. Falta el motor de recomendaciones, que además debe responder en menos de 100 ms y, en un segundo arranque, quedar operativo en pocos segundos sin repetir la barrida inicial (enunciado §4.B y §6).

## What Changes

- Nuevo microservicio `services/recommender` (Python 3.11 + FastAPI + Uvicorn + Pydantic + `pymongo` + `pika` + `pandas` + `numpy` + `scikit-learn` + `scikit-surprise`):
  - Baseline ponderado de IMDb, similares por contenido (TF-IDF + coseno por bloques + re-ranking híbrido) y personalizadas con SVD (re-ranking que atenúa el sesgo de película para que las listas varíen entre usuarios), con Top-30 precomputado.
  - Resultados persistidos en MongoDB (`recs_similar`, `recs_user`, `recs_meta`) con *fingerprint*: el *warm start* los carga sin reentrenar.
  - Consumidor de `catalog.cleaned` idempotente, construcción en un hilo aparte y única escritura de `status: "READY"`.
  - Filtrado en cada request de lo que el usuario ya calificó y reentrenamiento periódico en segundo plano con intercambio atómico.
  - Endpoints `GET /health`, `GET /recommendations/user/{user_id}` y `GET /recommendations/similar/{movie_id}` con un único formato de respuesta.
- `docker-compose.yml`: servicio `recommender` solo en `internal_net`, sin puertos, con `healthcheck`.
- `.env.example`: variable `RETRAIN_INTERVAL_MIN`.
- `services/graphql-api/src/recommenderClient.js`: se simplifica al contrato `{ movie_ids, strategy }` y acota `limit` a 30.
- `scripts/`: evaluación offline (selección sobre el 80 %, RMSE/MAE sobre el 20 %, cobertura y Jaccard) y medición de latencia; resultados volcados en el `README.md`.
- `docs/architecture.md` y `AGENTS.md`: el *warm start* carga artefactos persistidos en lugar de reconstruir en RAM (corrección ya aplicada junto con esta propuesta).

## Capabilities

### New Capabilities
- `recommender`: ciclo de vida del motor (construcción, persistencia, *warm start*, reentrenamiento), algoritmos observables, contrato HTTP, latencia y evaluación.

### Modified Capabilities
- `graphql-api`: la delegación de recomendaciones pasa a un único formato de respuesta y un `limit` máximo de 30.
- `infra-and-seed`: se agrega el servicio `recommender` a la topología.

## Impact

- `services/recommender/`: nuevo.
- `services/graphql-api/src/recommenderClient.js`: simplificación; sin cambios de schema ni de resolvers.
- `docker-compose.yml`, `.env.example`, `README.md`, `docs/architecture.md`, `AGENTS.md`.
- `scripts/evaluate_recommender.py`, `scripts/bench_recommender.py`, `docs/recommender-evaluation.md`: nuevos.
- MongoDB: nuevas colecciones `recs_similar`, `recs_user`, `recs_meta`. El recomendador solo escribe en ellas y en `system_state`.
- Sin cambios en `curation-agent` ni `ingestion-worker`.
