## 1. Estructura Base y Servidor MCP

- [x] 1.1 Crear `services/curation-agent/package.json` (ESM; `@modelcontextprotocol/sdk` `^1`, `mongodb` `^6`, `amqplib` `^0.10.5`, `ai` `^4.3.16`, `@ai-sdk/google` `^1.2.15`, `zod` `^3.25`; scripts `start` y `test`), `Dockerfile` (`node:20-alpine`) y `.dockerignore`. Verificar que `npm install` resuelve sin conflictos de peer dependencies.
- [x] 1.2 Implementar `src/config.js` y `src/mcp/server.js` con las 7 herramientas de `design.md` §2, esquemas Zod, EJSON y logs solo a `stderr`. Verificar con `node --check`.
- [x] 1.3 Implementar `src/mcp/client.js` (lanza el servidor por stdio pasando `MONGO_URI` en `env`, convierte errores de herramienta en excepciones). Verificar con `node --check`.

## 2. Reglas Determinísticas

- [x] 2.1 Implementar `src/rules/normalize.js` (R2, R3, R4, fechas de R6). Agregar `test/normalize.test.js` con los casos de los scenarios (`"1981è"`, `-1994`, `"1h 25m"`, `"1,234"`, `"Action, Drama"`, `"16/08/2026"`, `"08/16/2026"`, `"01/09/2024"`, `"31/02/2024"`, `"circa 2023"`, epoch en ms). Verificar con `npm test`.
- [x] 2.2 Implementar `src/rules/movies.js` (normalización y R1 con mapa `oldId → canonicalId`) y `test/movies.test.js` (completitud, desempate por votos y por `_id`, tildes, homónimas con distinto `imdb.id`, documento sin `imdb.id` con grupo de un único id, de varios y de ninguno). Verificar con `npm test`.
- [x] 2.3 Implementar `src/rules/reviews.js` (R5 con la lista cerrada, R6, R7, R8 con anónimos, conversión de ratings string) y `test/reviews.test.js` (incluyendo que `"???"`, `"OK"`, `"1234"` y solo espacios se eliminan, y `"10/10"`, `"good"`, `"nice"` se conservan). Verificar con `npm test`.
- [x] 2.4 Implementar `src/audit.js` (categorías cerradas, 11 métricas, `extra`, detalle sin `user_email`) y `test/audit.test.js` que compruebe las claves exactas de `metrics`. Verificar con `npm test`.

## 3. Imputación LLM y Mensajería

- [x] 3.1 Implementar `src/llm.js` (lotes de 25, `generateObject` + Zod, guardrail, reintentos 4/8/16 s, cortacircuito, motivos de no resolución) con el generador inyectable, y `test/llm.test.js` con un generador falso (`reviewId` ajeno, lote fallido, sin clave, error de autenticación). Verificar con `npm test` sin red.
- [x] 3.2 Implementar `src/rabbitmq.js` (cola durable `catalog.cleaned`, *confirm channel*, mensaje persistente, reintentos). Verificar con `node --check`.
- [x] 3.3 Implementar `src/index.js` con el ciclo de vida (incluida la republicación en *warm start* con `INDEXING`) y el orden del pipeline de `design.md` §3 y §4, logs por etapa (conteos y progreso de lotes), aviso final de reseñas sin rating por `NO_API_KEY` y códigos de salida. Verificar con `node --check`.

## 4. Orquestación y Oráculo de Conteos

- [x] 4.1 Agregar `curation-agent` a `docker-compose.yml` según `design.md` §9. Verificar con `docker compose config`.
- [x] 4.2 Extender `scripts/explore_dataset.py` con una sección "Conteos esperados post-reglas" que implemente R1–R8 en Python según `design.md` e imprima los comentarios exactos repetidos más de 50 veces (los cortos, uno por uno), `moviesFinal`, las métricas determinísticas, `extra.ratingsCastFromString`, la cantidad de reseñas a imputar y `reviewsFinal` con todo imputado y sin clave. Verificar con `python scripts/explore_dataset.py`.
- [x] 4.3 Agregar a `README.md` una nota: sin `GEMINI_API_KEY` las reseñas sin rating válido quedan fuera de `reviews_clean` y, para imputarlas después, hay que configurar la clave y reinicializar con `docker compose down -v`. Verificar que la nota esté en el archivo.
- [x] 4.4 Agregar `hostname: rabbitmq` al servicio `rabbitmq` en `docker-compose.yml`. Verificar con `docker compose config`.

- [x] 4.5 Anonimizar `usr_0000` (categoría `USER_ANONYMIZED`), ajustar el índice parcial, el oráculo y los tests. Verificar con `npm test` y `python scripts/explore_dataset.py`.

## 5. Verificación End-to-End

Comandos para Git Bash desde la raíz del repositorio. Se asume `.env` con `GEMINI_API_KEY` salvo donde se indique. **`down -v` borra los volúmenes de MongoDB y RabbitMQ.**

**Conteos de referencia.** `python scripts/explore_dataset.py` hoy informa:

| Salida actual del script | Valor | Relación con `auditSummary` |
| :--- | ---: | :--- |
| Total movies / reviews | 19842 / 61488 | Igual a `moviesInitial` / `reviewsInitial`. |
| Años inválidos | 411 | Igual a `yearsNormalized`. |
| Runtimes inválidos | 333 | Igual a `runtimesFixed`. |
| Títulos con espacios | 417 | Igual a `titlesTrimmed`. |
| Géneros como string | 378 | Menor que `genresNormalized` (no cuenta arrays con espacios). |
| IMDb rating string o vacío | 153 | Menor que `imdbRatingsFixed` (no cuenta numéricos fuera de rango). |
| Grupos duplicados exactos | 647 | Distinta definición que `moviesDeduplicated` (cuenta grupos, sin normalizar tildes ni exigir `imdb.id`). |
| Spam / vacíos | 771 | Cercano a `spamReviewsPurged`, no igual (ver tabla de R5 en `design.md`). |
| Fechas string | 733 | No incluye fechas numéricas ni el filtrado previo de R5. |
| Votos colisionados | 458 | Grupos antes de R1/R5; distinto de `duplicateVotesResolved`. |
| Ratings nulos / string / fuera de rango | 928 / 873 / 1211 | Cotas superiores: parte cae por R5, R7 o R8. |

Las métricas que no coinciden 1:1 se comparan **únicamente** contra la sección agregada en la tarea 4.2, calculada con las reglas finales.

- [x] 5.1 **Cold start:**
  ```bash
  docker compose down -v && docker compose up --build -d
  docker compose logs -f curation-agent
  docker compose ps -a curation-agent
  ```
  Esperado: etapas R1–R8, progreso de lotes, publicación de `catalog.cleaned` y estado `Exited (0)`.
- [x] 5.2 **Estado, cola e índices:**
  ```bash
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'db.system_state.findOne()'
  docker compose exec rabbitmq rabbitmqctl list_queues name durable messages
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'printjson({movies: db.movies.countDocuments(), reviews: db.reviews.countDocuments(), moviesClean: db.movies_clean.countDocuments(), reviewsClean: db.reviews_clean.countDocuments()})'
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'printjson(db.reviews_clean.getIndexes())'
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'printjson(db.audit_details.aggregate([{$group:{_id:"$category",n:{$sum:1}}}]).toArray())'
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'print(db.audit_details.countDocuments({$or:[{"before.user_email":{$exists:true}},{"after.user_email":{$exists:true}}]}))'
  ```
  Esperado: `INDEXING` con `curationCompleted: true`; `catalog.cleaned` durable con 1 mensaje; crudas en 19842 / 61488; índice único parcial presente; solo categorías de la lista; `0` correos en el detalle.
- [x] 5.3 **Auditoría en Apollo Sandbox** (`http://localhost:4000/graphql`):
  ```graphql
  query {
    systemStatus { status curationCompleted }
    auditSummary {
      moviesInitial moviesFinal reviewsInitial reviewsFinal completedAt
      metrics {
        moviesDeduplicated yearsNormalized runtimesFixed genresNormalized
        imdbRatingsFixed titlesTrimmed spamReviewsPurged datesNormalized
        orphanReviewsRemoved duplicateVotesResolved ratingsImputedByLlm
      }
    }
    auditDetails(category: "RATING_LLM", limit: 5) { total items { before after justification } }
  }
  ```
  Esperado: valores distintos de cero, coincidentes con el script (tarea 4.2), e invariantes de `design.md` §8 cumplidas.
- [x] 5.4 **Warm start sin tokens** (con `INDEXING` republica; con `READY` no):
  ```bash
  docker compose down && docker compose up -d
  docker compose logs --since 2m curation-agent
  docker compose ps -a curation-agent
  # republicación en INDEXING: comparar la cola antes y después
  docker compose exec rabbitmq rabbitmqctl list_queues name messages
  docker compose up -d curation-agent && docker compose logs --since 1m curation-agent
  docker compose exec rabbitmq rabbitmqctl list_queues name messages
  # READY forzado: no publica
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'db.system_state.updateOne({_id:"lifecycle"},{$set:{status:"READY"}})'
  docker compose up -d curation-agent && docker compose logs --since 1m curation-agent
  docker compose exec rabbitmq rabbitmqctl list_queues name messages
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'db.system_state.updateOne({_id:"lifecycle"},{$set:{status:"INDEXING"}})'
  ```
  Esperado: log de *warm start*, ningún lote enviado a Gemini, `Exited (0)` y `completedAt` sin cambios. En `INDEXING`, `catalog.cleaned` suma 1 mensaje por ejecución; en `READY`, la cantidad no cambia.
- [x] 5.5 **Caída a mitad de proceso:**
  ```bash
  docker compose down -v && docker compose up --build -d
  docker compose logs -f curation-agent      # cortar con Ctrl+C al ver los primeros lotes
  docker compose kill curation-agent
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'db.system_state.findOne()'
  docker compose up -d curation-agent
  docker compose logs -f curation-agent
  ```
  Esperado: tras el `kill`, `CLEANING` con `curationCompleted: false`; al relanzar, reconstrucción completa, `Exited (0)` y mismos conteos determinísticos que 5.2.
- [x] 5.6 **Sin `GEMINI_API_KEY`:**
  ```bash
  docker compose down -v && GEMINI_API_KEY= docker compose up --build -d
  docker compose logs -f curation-agent
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'const s=db.audit_logs.findOne(); printjson({reviewsFinal:s.reviewsFinal, imputed:s.metrics.ratingsImputedByLlm, extra:s.extra}); print(db.audit_details.countDocuments({category:"RATING_UNRESOLVED"}))'
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'db.system_state.findOne()'
  docker compose exec rabbitmq rabbitmqctl list_queues name messages
  ```
  Esperado: `Exited (0)`, `imputed: 0`, `ratingsUnresolved` igual a la cantidad de `RATING_UNRESOLVED` y a las reseñas a imputar del script, motivo `NO_API_KEY`, `INDEXING`, mensaje en `catalog.cleaned` y, al final del log, `N reseñas sin rating por falta de GEMINI_API_KEY; para imputarlas: docker compose down -v`.
- [x] 5.7 **Voto procesado por el worker contra `movies_clean`** (forzar `READY` solo para la prueba):
  ```bash
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'db.system_state.updateOne({_id:"lifecycle"},{$set:{status:"READY"}})'
  MOVIE_ID=$(docker compose exec -T mongodb mongosh dcic_flix --quiet --eval 'print(db.movies_clean.find().sort({"imdb.votes":-1}).limit(1).next()._id.toString())' | tr -d '\r')
  docker compose exec mongodb mongosh dcic_flix --quiet --eval "printjson(db.movies_clean.findOne({_id:ObjectId('$MOVIE_ID')},{title:1,communityStats:1}))"
  curl -s http://localhost:4000/graphql -H 'content-type: application/json' -d "{\"query\":\"mutation { submitReview(userId: \\\"usr_test\\\", userName: \\\"Test\\\", movieId: \\\"$MOVIE_ID\\\", rating: 5, comment: \\\"Prueba de integracion de la fase 3\\\") { accepted eventId } }\"}"
  # repetir el curl cambiando rating: 5 por rating: 1
  docker compose logs --since 2m ingestion-worker
  docker compose exec mongodb mongosh dcic_flix --quiet --eval "printjson({mine: db.reviews_clean.find({user_id:'usr_test'}).toArray(), movie: db.movies_clean.findOne({_id:ObjectId('$MOVIE_ID')},{communityStats:1})})"
  ```
  Esperado: dos `ack`, un único documento `usr_test` con `rating: 1` y `source: "USER_LIVE"`, y `reviewCount` aumentado en exactamente 1.
- [x] 5.8 **Restaurar tras 5.7:**
  ```bash
  docker compose exec mongodb mongosh dcic_flix --quiet --eval "db.reviews_clean.deleteMany({user_id:'usr_test'}); const m=ObjectId('$MOVIE_ID'); const [s]=db.reviews_clean.aggregate([{\$match:{movie_id:m}},{\$group:{_id:null,a:{\$avg:'\$rating'},n:{\$sum:1}}}]).toArray(); db.movies_clean.updateOne({_id:m},{\$set:{communityStats:{avgRating:s?Number(s.a.toFixed(2)):null,reviewCount:s?s.n:0}}}); db.system_state.updateOne({_id:'lifecycle'},{\$set:{status:'INDEXING'}})"
  ```
  Esperado: `communityStats` igual al previo a 5.7 y `status: "INDEXING"`.
- [x] 5.9 **Las colas sobreviven a la recreación del contenedor:**
  ```bash
  docker compose stop ingestion-worker
  docker compose exec rabbitmq rabbitmqadmin publish routing_key=user.interactions payload='{"eventId":"persist-test","userId":"usr_test","userName":"Test","movieId":"000000000000000000000000","rating":5,"comment":"persistencia"}' properties='{"delivery_mode":2}'
  docker compose exec rabbitmq rabbitmqctl list_queues name durable messages
  docker compose down
  docker compose up -d mongodb rabbitmq
  docker compose exec rabbitmq rabbitmqctl list_queues name durable messages
  docker compose up -d
  docker compose logs --since 1m ingestion-worker
  ```
  Esperado: `user.interactions` conserva 1 mensaje tras `down` y `up`. Al volver el worker lo consume y lo descarta sin reencolar (la película no existe), sin dejar datos de prueba.

- [x] 5.10 **Anónimas:**
  ```bash
  docker compose logs curation-agent    # sin errores de insertMany (E11000)
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'const s=db.audit_logs.findOne(); printjson({reviewsFinal:s.reviewsFinal, inserted:db.reviews_clean.countDocuments(), anonymous:db.reviews_clean.countDocuments({user_id:""}), usr0000:db.reviews_clean.countDocuments({user_id:"usr_0000"}), audited:db.audit_details.countDocuments({category:"USER_ANONYMIZED"})})'
  docker compose exec mongodb mongosh dcic_flix --quiet --eval 'printjson(db.reviews_clean.aggregate([{$match:{user_id:""}},{$group:{_id:"$movie_id",n:{$sum:1}}},{$match:{n:{$gt:1}}},{$sort:{n:-1}}]).toArray().slice(0,3))'
  ```
  Esperado: `inserted` igual a `reviewsFinal`, `usr0000` en 0, `audited` igual a `extra.usersAnonymized` del script y al menos una película con más de una reseña anónima. Con `READY` forzado, `users(search: "usr_0000")` y `users(search: "Anonymous")` devuelven `[]`.

## 6. Resultados de la Verificación (2026-12-05, con anonimización de `usr_0000`)

| Paso | Resultado |
| :--- | :--- |
| `npm test` | 21/21. |
| 5.1 | Cold start con Gemini (`gemini-3.5-flash-lite`): 86 lotes, 0 fallidos (hubo reintentos por "high demand" y timeouts), `Exited (0)`. Tarda más de 7 minutos. |
| 5.2 | `INDEXING` / `curationCompleted: true`; crudas 19842 / 61488; curadas 19155 / 59277; 0 correos en el detalle. |
| 5.3 | Consulta HTTP a `/graphql`: métricas iguales al script; `ratingsImputedByLlm` 2130, igual a los detalles `RATING_LLM`. |
| 5.4 | Warm start en `INDEXING`: republica sin lotes a Gemini; `completedAt` sin cambios. Con `READY` no publica (probado en la corrida anterior a la anonimización). |
| 5.5 | `kill` tras el lote 2/86: `CLEANING` / `false` sin datos escritos; al relanzar rehace todo. La caída durante la escritura se probó en la corrida anterior (4000 reseñas parciales, reconstrucción sin duplicados). |
| 5.6 | Sin clave: `imputed: 0`, 2130 `NO_API_KEY`, `reviewsFinal` 57147, aviso final en el log. |
| 5.7 / 5.8 | Dos votos: un único documento `usr_test` (`USER_LIVE`), `reviewCount` 41 → 42; restaurado a `4.66 / 41`. |
| 5.9 | Tras `down` + `up`, `user.interactions` conserva el mensaje; el worker lo descarta sin reencolar. |
| 5.10 | `insertMany` completo (insertadas = `reviewsFinal`); 459 anónimas; 24 películas con más de una; 0 `usr_0000`; 231 `USER_ANONYMIZED`; en `READY`, `users(search:)` no devuelve anónimos. |

| Conteo (script = `audit_logs`) | Valor |
| :--- | ---: |
| `moviesFinal` / `moviesDeduplicated` | 19155 / 687 |
| `yearsNormalized` / `runtimesFixed` | 411 / 333 |
| `genresNormalized` / `imdbRatingsFixed` / `titlesTrimmed` | 619 / 403 / 417 |
| `spamReviewsPurged` / `datesNormalized` | 1404 / 910 |
| `orphanReviewsRemoved` / `duplicateVotesResolved` | 350 / 457 |
| `extra`: votos IMDb / remapeadas / fechas ambiguas / no parseables | 424 / 2315 / 74 / 381 |
| `extra`: ratings convertidos / usuarios anonimizados | 871 / 231 |
| Reseñas imputadas (distribución 1..5) | 2130 (153 / 105 / 733 / 696 / 443) |
| `reviewsFinal` con Gemini / sin clave | 59277 / 57147 |

**Repetición desde cero** (`docker compose down -v && docker compose up --build -d`): mismos conteos determinísticos; 86 lotes sin fallos ni reintentos, unos 8 minutos de curación. La distribución de ratings imputados varía levemente entre corridas (153 / 104 / 734 / 694 / 445): la salida del modelo no es reproducible bit a bit.

