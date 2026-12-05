## Context

Tras la Fase 3, MongoDB contiene `movies_clean` y `reviews_clean`, `audit_logs {_id:"summary"}` con `completedAt`, y `system_state {status:"INDEXING", curationCompleted:true}`. `graphql-api` ya delega en `http://recommender:8000` cuando el estado es `READY`. La Fase 4 construye ese servicio. Ver `proposal.md` y `specs/`.

### Mediciones sobre la base curada

Tomadas el 2026-12-05 sobre la curación con Gemini (0 lotes fallidos), desde un contenedor `python:3.11-slim` en `internal_net`, en una máquina con 12 CPU y 15 GB asignados a Docker.

**Reseñas** (59.277; 58.818 con `user_id`; 459 anónimas; 2.130 imputadas por LLM; media 3,528, desvío 0,895; 0 pares usuario–película repetidos):

| Distribución (sin anónimas) | min | p25 | p50 | p75 | p90 | p99 | max | media |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Reseñas por usuario (2.000) | 10 | 18 | 25 | 37 | 53 | 71 | 74 | 29,4 |
| Reseñas por película reseñada (12.129) | 1 | 1 | 2 | 5 | 17 | – | 54 | 4,85 |

7.026 de las 19.155 películas no tienen ninguna reseña con usuario.

| Mínimo N de reseñas | Películas candidatas | % de reseñas cubiertas |
| ---: | ---: | ---: |
| 1 | 12.129 | 100 % |
| 3 | 5.155 | 84,6 % |
| 5 | 3.046 | 72,2 % |
| **10** | **1.515** | **56,5 %** |
| 15 | 1.374 | 53,6 % |
| 20 | 982 | 41,9 % |

**Películas** (19.155): sin `imdb.rating` 260; sin `imdb.votes` 19; sin alguno de los dos 261 (1,4 %); sin `plot` 0; sin `fullplot` 292; sin `genres` 42; sin `cast` 199; sin `directors` 228; ninguna con los cuatro campos de la *soup* vacíos. `plot`: mediana 28 palabras (p10 15, p90 37). `cast`: como máximo 4 nombres.

**Baseline** sobre las 18.894 válidas: `C` = 6,6697; `m` (p85 de votos) = 33.258; mediana de votos 2.872; 2.834 películas con `votes >= m`; WR entre 3,18 y 9,24 (mediana 6,67). Top 3: *The Shawshank Redemption* 9,24, *Band of Brothers* 9,15, *The Godfather* 9,12.

**Vocabulario TF-IDF** (`stop_words="english"`):

| `ngram_range` | `min_df` | Términos | Bigramas | Matriz dispersa |
| :--- | ---: | ---: | ---: | ---: |
| (1,2) | 1 | 390.724 | 315.987 | 6,5 MB |
| **(1,2)** | **2** | **53.670** | **24.472** | **3,8 MB** |
| (1,2) | 3 | 28.374 | 8.998 | 3,4 MB |
| (1,2) | 5 | 15.126 | 3.218 | 3,1 MB |

De 43.946 directores y actores distintos, 30.622 aparecen en una sola película, 13.324 en dos o más y 7.685 en tres o más.

**SVD** (sin anónimas): la selección y la evaluación están en la decisión 8 y en `docs/recommender-evaluation.md`.

**Costos** (exploración previa): predicción vectorizada y Top-30 de 2.000 usuarios sobre 1.515 candidatas < 0,1 s; lectura + TF-IDF + coseno por bloques de 500 de las 19.155 películas 8,5 s. Los del servicio implementado están en «Resultados de la verificación».

## Goals / Non-Goals

**Goals:**
- Llevar el sistema a `READY` y responder en menos de 100 ms (p95), también durante un reentrenamiento.
- *Warm start* en pocos segundos sin reentrenar, con MongoDB como única fuente de verdad.
- Resultados reproducibles (`random_state`, orden de lectura por `_id`).

**Non-Goals:**
- Entrenar o calcular similitudes dentro de un request.
- Actualización incremental del modelo con cada voto.
- Reindexar contenido por reseñas nuevas (solo depende del catálogo).
- Volúmenes adicionales, caches externas o puertos publicados.
- Frontend (Fase 5).

## Decisions

### 1. Estructura del servicio
`services/recommender/`:
- `app/config.py`: variables de entorno.
- `app/db.py`: clientes MongoDB (uno de construcción y uno de request con `timeoutMS=80`).
- `app/baseline.py`, `app/content.py`, `app/collaborative.py`: funciones puras sobre datos ya leídos.
- `app/store.py`: persistencia, validación y carga de artefactos.
- `app/builder.py`: instantánea en memoria, `reconcile()` y su hilo.
- `app/consumer.py`: hilo de `pika`.
- `app/api.py`: FastAPI. `app/main.py`: arranque.
- `tests/`: `unittest` de la biblioteca estándar (sin dependencias nuevas).

Un solo proceso de Uvicorn (un *worker*): el estado vive en memoria. Los endpoints son funciones síncronas y corren en el *threadpool*.

### 2. Artefactos persistidos
- `recs_similar`: `{ _id: <movie_id string>, ids: [<movie_id>] }`, hasta 30; uno por película.
- `recs_user`: `{ _id: <user_id>, ids: [...], strategy: "svd" }`, hasta 30; uno por usuario con historial.
- `recs_meta`: `{ _id: "current", schemaVersion, fingerprint: { curationCompletedAt, reviewsCount, reviewsMaxUpdatedAt }, builtAt, counts: { similar, users }, baseline: { ids (200), C, m, eligible, excluded }, metrics: { candidates, minReviews, vocabulary, contentSeconds, collaborativeSeconds, persistSeconds } }`.
- `fingerprint` = `completedAt` de `audit_logs.summary` + cantidad de documentos de `reviews_clean` + `max(updatedAt)` de `reviews_clean`. Se toma **antes** de leer los datos: si algo cambia durante el entrenamiento, la siguiente conciliación lo detecta.
- `updatedAt` lo escribe `ingestion-worker` en cada *upsert* (`processor.js`), así que un cambio de voto, que no altera el conteo, también dispara el reentrenamiento. Las reseñas de la curación no tienen el campo (`null` hasta el primer voto).
- `schemaVersion` es una constante del código: se incrementa al cambiar algoritmos o parámetros, para no cargar artefactos viejos.
- Los artefactos son **válidos** si existe `recs_meta`, coinciden `schemaVersion` y `curationCompletedAt`, y las cantidades de ambas colecciones coinciden con `counts`.

**Escritura:** cada colección se llena en una temporal (`*_tmp`) y se publica con `rename(dropTarget=True)`, atómico por colección; `recs_meta` se escribe al final. En una construcción completa, `recs_meta` se borra antes de empezar, de modo que una caída intermedia deja los artefactos inválidos y se rehacen. En un reentrenamiento solo se reemplazan `recs_user` y `recs_meta`; una caída entre ambos deja un conteo desactualizado, que se corrige en la siguiente conciliación.

**Alternativas descartadas:** pickle en un volumen (segunda fuente de verdad, desincronizable con `down -v` parcial); persistir los factores SVD (no hace falta predecir en el request).

### 3. Ciclo de vida: una sola operación de conciliación
Un único hilo constructor ejecuta `reconcile()` al arrancar, al recibir `catalog.cleaned` y cada `RETRAIN_INTERVAL_MIN`. Al ser un solo hilo, nunca hay dos construcciones simultáneas; los avisos que llegan mientras construye solo dejan marcada una nueva pasada, que normalmente no encuentra nada que hacer.

| Situación | Acción |
| :--- | :--- |
| `curationCompleted` distinto de `true` | Nada. |
| Memoria vacía y artefactos válidos con *fingerprint* igual | Cargar a RAM. **Sin entrenar.** Si el estado es `INDEXING`, escribir `READY`. |
| Artefactos válidos pero cambiaron las reseñas, estado `READY` | Cargar y servir de inmediato; reconstruir solo lo colaborativo en segundo plano. |
| Artefactos válidos pero cambiaron las reseñas, estado `INDEXING` | Cargar, reconstruir lo colaborativo, persistir y escribir `READY`. |
| Artefactos ausentes o inválidos | Si el estado es `READY`, volver a `INDEXING`. Construcción completa, persistir, intercambiar y escribir `READY`. |
| Memoria vigente y mismo *fingerprint* | Ignorar (log `Fingerprint vigente`). |
| Memoria vigente y cambió el conteo o `max(updatedAt)` | Reconstruir solo lo colaborativo, persistir e intercambiar. El estado no cambia. |

- `READY` lo escribe solo el recomendador, después de persistir, con `updateOne({_id:"lifecycle", curationCompleted:true, status:"INDEXING"})`.
- Si una construcción falla, el estado queda en `INDEXING` (o `READY` con la instantánea anterior, si era un reentrenamiento) y se reintenta con espera creciente (5 s hasta 60 s).
- **Instantánea inmutable:** todas las estructuras viven en un objeto que se reemplaza asignando una sola referencia; cada request lee la referencia una vez.

**Sobre un *fingerprint* con reseñas distintas:** “no coincide → se reconstruye” se cumple, pero cuando solo cambiaron las reseñas se sirve la instantánea persistida mientras tanto. Así un reinicio tras votos recientes sigue habilitado desde el primer segundo (enunciado §4.B).

### 4. Consumidor de `catalog.cleaned`
Hilo propio con su propia `pika.BlockingConnection`; declara la cola durable, `prefetch_count=1`. El *callback* hace `basic_ack` al recibir, avisa al constructor y retorna, por lo que nunca bloquea los *heartbeats*. Ante cualquier error de conexión reconecta con espera creciente (2 s hasta 30 s), sin límite de intentos. Perder el aviso tras el `ack` no es un problema: al arrancar con `curationCompleted: true` se concilia sin esperar el evento.

### 5. Contrato HTTP
Respuesta única: `{ "movie_ids": [string], "strategy": "svd" | "baseline" | "content" }`.

| Caso | `movie_ids` | `strategy` |
| :--- | :--- | :--- |
| Usuario con historial | su Top-30 menos lo ya calificado | `svd` |
| Usuario sin historial o desconocido | baseline menos lo ya calificado | `baseline` |
| Película conocida | su Top-30 | `content` |
| Película desconocida o id inválido | `[]` | `content` |
| Sin instantánea cargada todavía | `[]` | `baseline` / `content` según el endpoint |

`limit` por defecto 12, acotado a `1..30`; un valor no numérico usa el defecto. Nunca se responde 500 por estos casos.

`GET /health` responde 200 mientras el proceso viva: `{ status: "ok", state: "waiting_catalog" | "building" | "ready" | "error", ready, retraining, rabbitmqConnected, fingerprint, builtAt }`. El *healthcheck* de Docker no espera a `READY`.

### 6. Baseline (WR de IMDb)
- Película **elegible**: `imdb.rating` numérico, `imdb.votes` numérico y `> 0`. Las 261 restantes quedan fuera del ranking baseline y del cálculo de `C` y `m`; pueden aparecer en similares y en SVD.
- `C` = media de `imdb.rating` de las elegibles; `m` = percentil 85 de sus votos; `WR = v/(v+m)·R + m/(v+m)·C`. Desempate: más votos, luego menor `_id`.
- Se guardan las 200 primeras: el máximo de reseñas por usuario es 74, así que tras filtrar lo visto siempre quedan al menos 30.

### 7. Similares por contenido
- *Soup*: `directors`, `cast` y `genres` como tokens sin espacios, signos ni tildes (`"Todd Phillips"` → `toddphillips`, `"Sci-Fi"` → `scifi`), seguidos de `plot` (no falta en ninguna película).
- `TfidfVectorizer(ngram_range=(1,2), stop_words="english", min_df=2, max_features=60000, dtype=float32)`.
  - `min_df=2`: un término presente en una sola película no puede aportar a ningún producto entre dos películas; quitarlo reduce el vocabulario de 390.724 a 53.670. `min_df=3` eliminaría además 5.639 personas compartidas por exactamente dos películas.
  - `max_features=60000`: cota superior por encima de los 53.670 medidos, así no trunca hoy. Con 20.000 el Top-12 solo coincide en un 75 % con el calculado sin límite; con 50.000, en un 95 %. El tiempo es el mismo.
- Coseno por **bloques de 500 filas** (`X[bloque] @ Xᵀ`, vectores ya normalizados L2); la fila propia se excluye; `argpartition` retiene 40 candidatos. Bloques de 2.000 elevan la memoria pico de ~750 MB a ~1.100 MB en la prueba comparativa sin ganar tiempo. Nunca se materializa 19.155 × 19.155 (1,4 GB en `float32`).
- Re-ranking: `score = coseno × WR/10`; se guardan los 30 mejores. Todas las películas tienen al menos 30 candidatos con coseno > 0.
- **WR nulo** (261 películas no elegibles): se usa `C` (equivale a la fórmula con `v = 0`).
- `WR/10` y no *min-max*: *min-max* anularía a la peor película aunque fuera la más parecida.

### 8. Personalizadas (SVD)
- Entrada: reseñas con `user_id` no vacío, leídas ordenadas por `_id`.
- **Candidatas: `N = 10`** reseñas con usuario → 1.515 películas y 56,5 % de las reseñas. Con `N = 5`, en la exploración previa el 13,2 % de las recomendaciones del Top-30 eran películas con menos de 10 reseñas. 1.515 supera con holgura lo máximo visto por un usuario (74) más 30.
- **Protocolo sin optimismo** (`scripts/evaluate_recommender.py`): se aparta un 20 % de prueba; la grilla y el re-ranking se eligen solo sobre el 80 % restante (validación cruzada de 5 particiones); recién entonces se mide sobre el 20 %.
- **Criterio:** la mayor cobertura (películas distintas en el Top-12 de todos los usuarios) con RMSE no peor que media + sesgos. Mínimo razonable de variedad, fijado antes de mirar la grilla: cobertura ≥ 30 % y Jaccard medio ≤ 0,10.

| Factores | Épocas | Reg. | RMSE | MAE | ¿RMSE ≤ baseline? | Distintas | Cobertura | Jaccard |
| ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: |
| – | – | – | 0.8142 | 0.6386 | referencia (media + sesgos) | 14 | 0.9% | 0.968 |
| 100 | 40 | 0.02 | 0.8130 | 0.6254 | **elegida** | 453 | 29.9% | 0.248 |
| 100 | 30 | 0.02 | 0.8152 | 0.6286 | no | 400 | 26.4% | 0.257 |
| 100 | 20 | 0.02 | 0.8209 | 0.6374 | no | 389 | 25.7% | 0.234 |
| 100 | 40 | 0.05 | 0.8097 | 0.6216 | sí | 325 | 21.5% | 0.302 |
| 100 | 20 | 0.05 | 0.8197 | 0.6365 | no | 322 | 21.3% | 0.262 |
| 100 | 30 | 0.05 | 0.8130 | 0.6263 | sí | 305 | 20.1% | 0.299 |
| 50 | 40 | 0.02 | 0.8082 | 0.6192 | sí | 276 | 18.2% | 0.343 |
| 100 | 20 | 0.1 | 0.8183 | 0.6357 | no | 234 | 15.4% | 0.309 |
| 50 | 30 | 0.02 | 0.8109 | 0.6230 | sí | 208 | 13.7% | 0.366 |
| 50 | 20 | 0.02 | 0.8172 | 0.6330 | no | 194 | 12.8% | 0.347 |
| 100 | 30 | 0.1 | 0.8105 | 0.6239 | sí | 192 | 12.7% | 0.363 |
| 100 | 40 | 0.1 | 0.8061 | 0.6177 | sí | 175 | 11.6% | 0.384 |
| 50 | 40 | 0.05 | 0.8059 | 0.6165 | sí | 173 | 11.4% | 0.399 |
| 50 | 20 | 0.05 | 0.8165 | 0.6326 | no | 166 | 11.0% | 0.376 |
| 50 | 30 | 0.05 | 0.8095 | 0.6216 | sí | 155 | 10.2% | 0.409 |
| 50 | 20 | 0.1 | 0.8157 | 0.6324 | no | 119 | 7.9% | 0.427 |
| 20 | 40 | 0.02 | 0.8043 | 0.6138 | sí | 113 | 7.5% | 0.500 |
| 20 | 30 | 0.02 | 0.8076 | 0.6185 | sí | 93 | 6.1% | 0.515 |
| 50 | 30 | 0.1 | 0.8078 | 0.6202 | sí | 91 | 6.0% | 0.478 |
| 20 | 20 | 0.02 | 0.8143 | 0.6293 | no | 89 | 5.9% | 0.479 |
| 50 | 40 | 0.1 | 0.8034 | 0.6139 | sí | 88 | 5.8% | 0.484 |
| 20 | 40 | 0.05 | 0.8029 | 0.6123 | sí | 76 | 5.0% | 0.565 |
| 20 | 20 | 0.05 | 0.8140 | 0.6294 | sí | 70 | 4.6% | 0.511 |
| 20 | 30 | 0.05 | 0.8067 | 0.6179 | sí | 65 | 4.3% | 0.564 |
| 20 | 20 | 0.1 | 0.8137 | 0.6298 | sí | 53 | 3.5% | 0.561 |
| 20 | 40 | 0.1 | 0.8013 | 0.6109 | sí | 49 | 3.2% | 0.661 |
| 20 | 30 | 0.1 | 0.8058 | 0.6174 | sí | 46 | 3.0% | 0.639 |

- **Elegida: `n_factors=100, n_epochs=40, reg_all=0.02`.** Aun siendo la de mayor cobertura admisible, no alcanza el mínimo (29,9 % y Jaccard 0,248).
- **Re-ranking:** el puntaje de orden es `mu + bu + (1 - λ)·bi + pu·qi`, con **λ = 0,5**, el menor valor que cumple ambos mínimos. No altera las predicciones (RMSE y MAE intactos).

| λ | Distintas | Cobertura | Jaccard | recall@12 (rating ≥ 4) | Media observada de lo recomendado |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 0.0 | 397 | 26.2% | 0.234 | 1.21% | 4.510 |
| 0.25 | 571 | 37.7% | 0.153 | 1.22% | 4.449 |
| **0.5 (elegida)** | 775 | 51.2% | 0.069 | 1.12% | 4.338 |
| 0.6 | 848 | 56.0% | 0.041 | 1.15% | 4.274 |
| 0.7 | 936 | 61.8% | 0.022 | 1.14% | 4.199 |
| 0.8 | 1125 | 74.3% | 0.012 | 1.12% | 4.109 |
| 0.9 | 1418 | 93.6% | 0.008 | 1.03% | 3.958 |
| 1.0 | 1508 | 99.5% | 0.006 | 0.75% | 3.610 |

Resultado final sobre el 20 % no usado para elegir:

| Modelo | RMSE | MAE |
| :--- | ---: | ---: |
| Media global | 0.8944 | 0.7541 |
| Media global + sesgos (`BaselineOnly`) | 0.8084 | 0.6305 |
| SVD `n_factors=100, n_epochs=40, reg_all=0.02` | 0.8065 | 0.6184 |

| Ranking sobre el 20 % de prueba | Distintas | Cobertura | Jaccard | recall@12 | Media observada |
| :--- | ---: | ---: | ---: | ---: | ---: |
| λ = 0.0 | 453 | 29.9% | 0.248 | 1.16% | 4.503 |
| λ = 0.5 | 796 | 52.5% | 0.070 | 1.21% | 4.319 |

Modelo servido (ajustado con el 100 %, λ = 0.5): 842 películas distintas en el Top-12 (55.6% de las candidatas), Jaccard medio 0.065.

- **Por qué restar `bi` y no MMR:** el problema es que las listas de *distintos usuarios* se parecen porque el sesgo de la película domina el puntaje; MMR diversifica dentro de una misma lista y no ataca eso.
- Predicción vectorizada (2.000 × 1.515), sin recortar a `1..5` (el recorte genera empates); un test la compara con `predict()`.
- Lo ya visto se pone en `-inf`; Top-30 por usuario. Reproducible con `random_state=42`.

### 9. Votos nuevos
- En cada request de usuario: `reviews_clean.find({user_id}, {movie_id})` (usa el índice `user_id_1`, comprobado con `explain`) y se descartan esos ids antes de aplicar `limit`. No se rellena la lista: con 30 precomputadas y 12 pedidas, hacen falta 19 votos sobre ellas dentro de un intervalo para que falten.
- Si la consulta falla o excede 80 ms, se responde la lista sin filtrar y se registra el aviso.
- Reentrenamiento cada `RETRAIN_INTERVAL_MIN` (10) solo si cambió el conteo o `max(updatedAt)`. Solo SVD y `recs_user`.
- El hilo único de construcción comparte proceso con la API. Sobre el servicio real, durante el reentrenamiento el p95 fue de 50 ms, dentro del presupuesto, por lo que no se usa un subproceso (ver «Resultados de la verificación»).

### 10. Docker y dependencias
- `python:3.11-slim`, dos etapas. La etapa de compilación instala `build-essential`, fija `numpy==2.4.6`, `Cython==3.3.2`, `setuptools==80.9.0`, `wheel==0.45.1` y construye las *wheels* con `--no-build-isolation`, para que `scikit-surprise` compile contra el mismo `numpy` de ejecución. La etapa final instala solo desde esas *wheels*.
- `requirements.txt` con todo el árbol fijado; verificado con `pip check` y un ajuste SVD: `fastapi==0.165.2`, `uvicorn==0.55.0`, `pydantic==2.14.4`, `pymongo==4.20.2`, `pika==1.5.1`, `pandas==2.3.3`, `numpy==2.4.6`, `scipy==1.17.1`, `scikit-learn==1.9.1`, `scikit-surprise==1.1.5`, `joblib==1.6.0`.
- Compose: solo `internal_net`, sin `ports`, `depends_on` `mongodb` y `rabbitmq` `service_healthy`, `restart: unless-stopped`, `healthcheck` con `python -c` y `urllib` contra `/health`.
- Variables: `MONGO_URI`, `RABBITMQ_URL`, `RETRAIN_INTERVAL_MIN`.

### 11. Evaluación y medición
- `scripts/evaluate_recommender.py`: protocolo de la decisión 8; imprime Markdown. Se ejecuta a mano con `docker compose run --rm --no-deps -T recommender python - < scripts/evaluate_recommender.py > docs/recommender-evaluation.md`. No corre en el arranque.
- `scripts/bench_recommender.py`: p50/p95/p99 de ambos endpoints sobre ids reales, ejecutado igual, dentro de la red.

## Risks / Trade-offs

- **[Trade-off] Variedad contra calidad aparente:** con λ = 0,5 la cobertura pasa de 29,9 % a 52,5 % y el Jaccard de 0,248 a 0,070 sobre el 20 % de prueba; la media observada de lo recomendado baja de 4,50 a 4,32 estrellas. recall@12 no empeora de forma distinguible (1,16 % → 1,21 % en prueba; 1,21 % → 1,12 % en validación cruzada).
- **[Limitación] Capacidad de ranking baja en términos absolutos:** recall@12 ≈ 1,2 %, contra ≈ 0,8 % de una lista al azar sobre 1.515 candidatas. Las calificaciones sintéticas dan poca señal personal.
- **[Trade-off] Mejora de SVD marginal sobre media + sesgos en prueba:** RMSE 0,8065 contra 0,8084 (0,2 %), MAE 0,6184 contra 0,6305 (1,9 %). La configuración de menor error (≈ 0,800 en la exploración previa) concentraba las listas en muy pocas películas; se priorizó la variedad.
- **[Trade-off] Re-ranking de similares concentrado:** como `m` = 33.258, la mayoría de las películas tiene WR ≈ `C`; la calidad solo altera el orden entre películas muy votadas.
- **[Trade-off] Un reinicio dentro del intervalo posterior a un voto** reentrena lo colaborativo en segundo plano.
- **[Riesgo] Cola de latencia durante el reentrenamiento:** el p95 cumple, pero en el endpoint de usuario el p99 llegó a 113 ms y el máximo a 263 ms (171 muestras en dos reentrenamientos), por contención del GIL. Si hiciera falta acotar el máximo, el reentrenamiento pasaría a un `ProcessPoolExecutor`.
- **[Riesgo] Memoria pico ~470 MB** durante la construcción completa (235 MB en reposo).
- **[Riesgo] Primera compilación de la imagen lenta** (varios minutos por `scikit-surprise`); queda en la caché de capas.
- **[Deuda] `pika.BlockingConnection`** figura como obsoleta para Pika 2.0; la versión está fijada en 1.5.1.

## Resultados de la verificación (2026-12-05)

| Prueba | Resultado |
| :--- | :--- |
| Construcción completa (artefactos borrados, `INDEXING`, `curation-agent` y `recommender` recreados) | `READY` a los 10,1 s del arranque: similares 7,84 s, SVD 1,15 s, persistencia 0,4 s. Los dos `catalog.cleaned` (pendiente y republicado) se confirmaron sin segunda construcción. |
| Latencia en reposo (1.000 pedidos por endpoint) | usuario p95 2,1 ms (máx. 3,1); similares p95 1,7 ms (máx. 3,3) |
| Latencia durante reentrenamiento | usuario p95 50,4 ms (p99 113, máx. 263); similares p95 50,2 ms (máx. 98); 0 errores |
| Voto nuevo | la película desaparece en la consulta siguiente a la ingesta (< 1 s), sin reentrenar |
| Reentrenamiento por voto nuevo y por cambio de voto | ambos disparados (1,6 s y 1,8 s), estado `READY`; un intervalo sin cambios no reentrena |
| Warm start (`down` sin `-v` y `up`) | artefactos cargados 2,5 s después de iniciar el contenedor, sin entrenar y sin pasar por `INDEXING`; recomendaciones por GraphQL a los 10,6 s de `docker compose up` |
| Recuperación sin `recs_meta` | `INDEXING`, `/health` 200 durante la construcción, `READY` a los 10,6 s |
| Reinicio de `rabbitmq` | la API siguió respondiendo; el consumidor reconectó en ~6 s |
| Pendiente | arranque en frío con `docker compose down -v`, antes de la entrega |
