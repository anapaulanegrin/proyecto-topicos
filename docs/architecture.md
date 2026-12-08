# Arquitectura y Especificación Técnica — DCIC-Flix26

Este documento consolida todas las decisiones de diseño, contratos entre microservicios, reglas de saneamiento, algoritmos de recomendación y restricciones de red del sistema. Es la fuente de verdad para generar las especificaciones de OpenSpec (`/opsx:propose`) y redactar el `README.md` de entrega.

---

## 1. Topología de Microservicios y Redes (Docker Compose)

El sistema se orquesta íntegramente mediante un único `docker-compose.yml` con **7 contenedores** distribuidos en **2 subredes aisladas** (`public_net` e `internal_net`), garantizando arranque automático (`docker compose up --build`) sin intervención manual.

### Diagrama de conectividad y aislamiento

```text
[ Navegador ] ──► [ frontend ] ──(public_net)──► [ graphql-api ] ──► [ Nube Google: Gemini API ]

Dentro de internal_net:

  [ graphql-api ]      ──► [ mongodb ]  (lecturas)
  [ graphql-api ]      ──► [ rabbitmq ]  (publica user.interactions)
  [ graphql-api ]      ──► [ recommender ]  (HTTP)

  [ rabbitmq ]         ──► [ ingestion-worker ] ──► [ mongodb ]

  [ curation-agent ]   ──► [ mongodb ]  (vía su servidor MCP interno)
  [ curation-agent ]   ──► [ rabbitmq ]  (publica catalog.cleaned)
  [ curation-agent ]   ──► [ Nube Google: Gemini API ]

  [ rabbitmq ]         ──► [ recommender ] ──► [ mongodb ]
```

### Inventario de servicios

| Servicio | Tecnología / Imagen | Redes Docker | Responsabilidad y restricciones |
| :--- | :--- | :--- | :--- |
| **`mongodb`** | `mongo` (oficial Docker Hub) | `internal_net` | Persistencia principal. Monta `./dataset/` en `/docker-entrypoint-initdb.d/`. Sin puertos expuestos al host en producción. Con `healthcheck` (`mongosh`). |
| **`rabbitmq`** | `rabbitmq:4-management` (oficial) | `internal_net` | Message broker con colas durables (`durable: true`). Absorbe ráfagas de interacciones y coordina la transición de catálogo limpio. Con `healthcheck`. |
| **`graphql-api`** | **Servidor GraphQL** (`@apollo/server` + Express) sobre Node.js + Mongoose + `amqplib` + Vercel AI SDK | `public_net`, `internal_net` | **Único API Gateway**. Sus resolvers sirven catálogo, perfiles de usuario, auditoría y estado desde MongoDB; delegan recomendaciones por HTTP a `recommender`; publican interacciones en RabbitMQ; resuelven LLM de UI (traducción / chat). |
| **`ingestion-worker`** | Node.js + `amqplib` + Mongoose | `internal_net` | Consumidor asincrónico de `user.interactions`. Persiste votos/comentarios en MongoDB con confirmación manual (`ack`) post-escritura. |
| **`curation-agent`** | Node.js + MCP (`@modelcontextprotocol/sdk`) + driver `mongodb` + `amqplib` + Vercel AI SDK (`ai`, `@ai-sdk/google`, `zod`) | `internal_net` | Ejecuta el saneamiento inicial (reglas determinísticas + Gemini para imputación de ratings) a través de su **propio servidor MCP interno**, que accede directo a MongoDB; genera la auditoría y emite `catalog.cleaned` en RabbitMQ. Es un proceso que termina al finalizar. Sin puertos expuestos. |
| **`recommender`** | Python + FastAPI + `pandas` + `scikit-learn` + `scikit-surprise` | `internal_net` | Motor de recomendaciones desacoplado. Precomputa los resultados al recibir `catalog.cleaned`, los persiste en MongoDB y en *warm start* los carga sin reentrenar. Responde en **< 100 ms**. Sin puertos expuestos. |
| **`frontend`** | SPA Web (React + Tailwind CSS) + Apollo Client | `public_net` | Interfaz de usuario responsiva basada en los mockups de `docs/design/`. **Restricción mandatoria:** aislado en `public_net`, sin conectividad ni resolución DNS hacia `mongodb` o `rabbitmq`. |

---

## 2. Esquema de Datos en MongoDB (Alineado al Dataset Real)

Base de datos: `dcic_flix`

1. **`movies` y `reviews` (Colecciones Crudas Semilla):**
   * Cargadas automáticamente en el primer arranque mediante los archivos JSON y scripts de `./dataset/` montados en `/docker-entrypoint-initdb.d/`. Nunca se sobrescriben de forma destructiva durante el saneamiento.
   * **Formato real de entrada (`movies`):** Extended JSON (`$oid`, `$date`), con subdocumentos `imdb` (`rating`, `votes`, `id`), `tomatoes` (`viewer`, `critic`, `consensus`, `dvd`, `rotten`, `fresh`, `production`, `boxOffice`, `website`, `lastUpdated`), `awards` (`wins`, `nominations`, `text`), más `title`, `year`, `runtime`, `genres`, `cast`, `directors`, `writers`, `languages`, `countries`, `rated`, `metacritic`, `plot`, `fullplot`, `poster`, `released`, `lastupdated`, `type` y `num_mflix_comments`.
   * **Formato real de entrada (`reviews`):** `{ _id: {$oid}, movie_id: {$oid}, user_id: "usr_0937", user_name: "Leo Roberts", user_email: "leo.roberts551@proton.me", rating: 4, comment: "...", date: {$date} }`.

2. **`movies_clean` (Catálogo Curado):**
   * `_id`: `ObjectId` (ID canónico tras deduplicación)
   * `title`: `String` (trimmed)
   * `year`: `Int32`
   * `runtime`: `Int32` (nullable si era inválido/negativo)
   * `genres`: `[String]` (array normalizado)
   * `cast`: `[String]`
   * `directors`: `[String]`
   * `writers`: `[String]`
   * `languages`: `[String]`
   * `countries`: `[String]`
   * `rated`: `String`
   * `metacritic`: `Int32`
   * `plot`: `String`
   * `fullplot`: `String`
   * `poster`: `String` (URL)
   * `released`: `ISODate`
   * `imdb`: `{ rating: Double, votes: Int32, id: Int32 }`
   * `awards`: `{ wins: Int32, nominations: Int32, text: String }`
   * `tomatoes`: `Object` (metadatos preservados del documento original)
   * `communityStats`: `{ avgRating: Double, reviewCount: Int32 }`

3. **`reviews_clean` (Reseñas Curadas + Nuevas Interacciones):**
   * `_id`: `ObjectId`
   * `movie_id`: `ObjectId` (referencia verificada contra `movies_clean._id`)
   * `user_id`: `String` (`usr_0001` .. `usr_2000`)
   * `user_name`: `String` (ej. `"Leo Roberts"`)
   * `user_email`: `String` (**privado en BD; excluido en las proyecciones hacia GraphQL/Frontend**)
   * `rating`: `Int32` (`1` a `5`, obligatorio)
   * `comment`: `String`
   * `date`: `ISODate`
   * `source`: `"SEED" | "LLM_IMPUTED" | "USER_LIVE"`

4. **`audit_logs` (Auditoría para `/audit`):**
   * **Documento Macro (`_id: "summary"`):**
     ```json
     {
       "moviesInitial": 20000,
       "moviesFinal": 19450,
       "reviewsInitial": 61000,
       "reviewsFinal": 58200,
       "metrics": {
         "moviesDeduplicated": 0,
         "yearsNormalized": 0,
         "runtimesFixed": 0,
         "genresNormalized": 0,
         "imdbRatingsFixed": 0,
         "titlesTrimmed": 0,
         "spamReviewsPurged": 0,
         "datesNormalized": 0,
         "orphanReviewsRemoved": 0,
         "duplicateVotesResolved": 0,
         "ratingsImputedByLlm": 0
       },
       "completedAt": "ISODate"
     }
     ```
   * **Documentos de Detalle (`audit_details`):**
     `{ entityType: "MOVIE" | "REVIEW", entityId: String, category: String, before: Mixed, after: Mixed, justification: String, createdAt: ISODate }`
     * `category` pertenece a una lista cerrada: `MOVIE_DEDUP`, `YEAR_RUNTIME`, `GENRES`, `IMDB_TITLE`, `SPAM_REVIEW`, `DATE`, `ORPHAN_REVIEW`, `USER_ANONYMIZED`, `DUPLICATE_VOTE`, `RATING_CAST`, `RATING_LLM`, `RATING_UNRESOLVED`.

5. **`system_state` (Coordinación de Ciclo de Vida):**
   * `_id: "lifecycle"`
   * `status`: `"INITIALIZING" | "CLEANING" | "INDEXING" | "READY"`
   * `curationCompleted`: `Boolean`
   * `updatedAt`: `ISODate`

6. **`recs_similar`, `recs_user`, `recs_meta` (Artefactos del `recommender`):** resultados precomputados y sus metadatos; ver sección 6.

---

## 3. Contratos de Mensajería (RabbitMQ)

Todas las colas se declaran con `durable: true` y los mensajes se publican con `persistent: true`.

1. **Cola `user.interactions` (Ingesta de votos y comentarios):**
   * **Productor:** `graphql-api` (desde `Mutation.submitReview`).
   * **Consumidor:** `ingestion-worker` (con `prefetch(10)` y `channel.ack(msg)` manual recién tras confirmar inserción/upsert en `reviews_clean` y actualizar `communityStats` en `movies_clean`).
   * **Payload JSON:**
     ```json
     {
       "eventId": "uuid-v4",
       "userId": "usr_0937",
       "userName": "Leo Roberts",
       "movieId": "573a13bff29313caabd5ef57",
       "rating": 5,
       "comment": "Excelente fotografía y guion.",
       "date": "2026-12-01T18:30:00.000Z"
     }
     ```
2. **Cola `catalog.cleaned` (Notificación de saneamiento finalizado):**
   * **Productor:** `curation-agent` (al finalizar todas las reglas y guardar `audit_logs`; lo republica si arranca con `curationCompleted: true` y `status: "INDEXING"`, por lo que el consumidor debe tolerar duplicados).
   * **Consumidor:** `recommender` (hace `ack` al recibirlo y dispara la construcción en un hilo aparte; ignora duplicados cuando ya está construyendo o sus resultados están vigentes).
   * **Payload JSON:** `{ "event": "CATALOG_CLEANED", "timestamp": "ISODate" }`

---

## 4. Máquina de Estados: Cold Start vs. Warm Start

* **Arranque en Frío (*Cold Start* — `curationCompleted: false`):**
  1. `mongodb` ejecuta `./dataset/` y queda `healthy`.
  2. `curation-agent` verifica `system_state`, establece `status: "CLEANING"` y ejecuta el saneamiento sobre las colecciones crudas hacia `*_clean`.
  3. Mientras `status != "READY"`, `graphql-api` lee el catálogo desde `movies` y `reviews` (con resolvers defensivos ante tipos corruptos) para permitir navegación y lectura de sinopsis/reseñas en el `frontend`, pero bloquea recomendaciones y nuevas mutaciones.
  4. Al terminar, `curation-agent` marca `curationCompleted: true`, `status: "INDEXING"` y publica `catalog.cleaned`.
  5. `recommender` recibe el evento, construye sus resultados (baseline, similares y personalizadas), los **persiste en MongoDB** y recién entonces escribe `status: "READY"`. Mientras construye, el estado sigue en `INDEXING`. Es el único servicio que escribe `READY`.
* **Arranque en Caliente (*Warm Start* — `curationCompleted: true`):**
  1. `curation-agent` lee `system_state`, comprueba `curationCompleted === true` y finaliza de inmediato sin re-ejecutar reglas ni gastar tokens de Gemini (si `status` sigue en `INDEXING`, antes republica `catalog.cleaned`).
  2. `recommender` comprueba el *fingerprint* de sus artefactos (`completedAt` de `audit_logs.summary` + cantidad y `max(updatedAt)` de `reviews_clean`). Si está vigente, los **carga en RAM en pocos segundos sin reentrenar** (el enunciado prohíbe repetir la barrida inicial).
  3. Si solo cambiaron las reseñas, carga y sirve los artefactos persistidos y reentrena lo colaborativo en segundo plano, sin abandonar `READY`.
  4. Si faltan, están incompletos o son de otra curación, el estado queda en `INDEXING` mientras reconstruye todo.
  5. Si arranca con `curationCompleted: true` y `status: "INDEXING"`, construye sin esperar el evento.
* **Salud:** `GET /health` del `recommender` responde mientras el proceso viva (no espera a `READY`, para no trabar `docker compose up`) e informa su estado interno.

---

## 5. Estrategia del Agente de Curación (`curation-agent`)

El agente opera con **arquitectura híbrida (determinística + semántica)** y **Vercel AI SDK + Gemini** (`GEMINI_API_KEY`). Tiene su **propio servidor MCP interno** (transporte stdio, lanzado como proceso hijo del agente), que habla directamente con MongoDB por `internal_net`; el agente, como cliente MCP, lee y escribe la base únicamente a través de esas herramientas. `graphql-api` no participa de la curación. El detalle normativo de cada regla está en la spec `curation-agent` de OpenSpec.

1. **Fase 1 — Reglas Determinísticas (en orden estricto de integridad):**
   * **R1 Deduplicación de películas:** Son duplicadas las que coinciden en título normalizado (trim, minúsculas, espacios colapsados, sin tildes), año ya parseado por R2 e `imdb.id` (un documento sin `imdb.id` se fusiona solo si su grupo de título y año tiene un único `imdb.id` distinto); conservar el registro con más campos no nulos (desempate: más `imdb.votes`, luego menor `_id`) y construir el diccionario de remapeo `oldId -> canonicalId`.
   * **R2 Años y duraciones:** Extraer el primer año válido de 4 dígitos en valores corruptos (`"2015è"` $\rightarrow$ `2015`); parsear duraciones (`"120 min"` $\rightarrow$ `120`, `"1h 25m"` $\rightarrow$ `85`; valores $\le 0$ o inválidos $\rightarrow$ `null`).
   * **R3 Géneros:** Convertir strings delimitados (`"Action, Drama"`) en arreglos limpios y sin repetidos (`["Action", "Drama"]`).
   * **R4 Ratings IMDb y títulos:** Convertir `imdb.rating` a número (`0.0..10.0`) o `null`, `imdb.votes` a entero o `null`, y normalizar espacios en títulos.
   * **R5 Purga de spam:** Descartar reseñas con `comment` vacío o igual (tras trim y minúsculas) a uno de los textos basura de la lista cerrada, derivada de los comentarios repetidos del dataset (`...`, `n/a`, `???`, `1234`, `none`, `ok`, `no comment`, `idk`, `asdf`, `movie`, `asdfghjkl`, `test`).
   * **R6 Fechas:** Normalizar `reviews.date` (strings heterogéneos y epoch en milisegundos) y `movies.lastupdated` a `ISODate`; lo no parseable queda en `null`.
   * **R7 Integridad referencial:** Remapear `movie_id` con el diccionario de R1 y eliminar toda reseña huérfana cuyo `movie_id` no exista en `movies_clean`.
   * **Anonimización:** `usr_0000` (`"Anonymous"`) pasa a `user_id` vacío. Las reseñas anónimas se conservan, pero no se deduplican entre sí.
   * **R8 Colisiones de votos:** Si un mismo `user_id` (no vacío) tiene múltiples reseñas sobre la misma película, conservar la más reciente con comentario válido.
2. **Fase 2 — Ratings e Imputación Semántica por Lotes con Gemini:**
   * Los enteros `1..5` se conservan y los strings `"1".."5"` se convierten sin LLM.
   * Las reseñas sobrevivientes con rating `null`, fuera de `1..5` o no numérico se procesan en lotes de 25 con `generateObject` (Vercel AI SDK + Zod), exigiendo `{ results: [{ reviewId, rating: int(1..5), justification: string }] }`, con modelo `GEMINI_MODEL`.
   * Validar estrictamente `reviewId` y rango (guardrail); registrar cada inferencia en `audit_details` con su justificación. Sin clave o ante fallos persistentes, las reseñas sin rating quedan fuera de `reviews_clean`, se auditan y la curación finaliza igual.

---

## 6. Estrategia Algorítmica del Motor de Recomendaciones (`recommender`)

Implementado en **Python + FastAPI** (`pandas`, `numpy`, `scikit-learn`, `scikit-surprise`). Todo cálculo matricial ocurre en segundo plano; los endpoints HTTP leen estructuras precomputadas en RAM (más una consulta indexada) para garantizar **latencia < 100 ms**. Los parámetros se justifican con mediciones en el `design.md` del change `04-recommender-service`.

1. **Nivel 0 — Baseline Ponderado de IMDb (Cold-Start de Usuario):**
   * Aplicado cuando el `user_id` no posee reseñas en `reviews_clean`.
   * Fórmula: $WR = \frac{v}{v+m}R + \frac{m}{v+m}C$, donde $R$ es `imdb.rating`, $v$ es `imdb.votes`, $C$ el promedio global y $m$ el percentil 85 de votos.
   * Las películas sin `imdb.rating` o sin `imdb.votes` (> 0) quedan fuera del ranking y del cálculo de $C$ y $m$.
2. **Nivel 1 y 2 — Filtrado Híbrido Basado en Contenido en 2 Etapas (*Retrieval + Re-ranking*) para "Películas similares":**
   * **Preparación:** *metadata soup* con `directors`, `cast` y `genres` como tokens sin espacios (`"Todd Phillips"` $\rightarrow$ `"toddphillips"`) más `plot`.
   * **Etapa 1 (Retrieval):** `TfidfVectorizer(ngram_range=(1, 2), stop_words='english', min_df=2, max_features=60000)` y coseno por bloques de 500 filas para extraer los Top-40 candidatos, excluyendo la propia película, sin materializar nunca una matriz densa.
   * **Etapa 2 (Re-ranking):** $\text{hybrid\_score} = \text{cosine\_sim} \times WR/10$ (sin WR se usa $C$). Se guarda el Top-30.
3. **Nivel 3 — Filtrado Colaborativo (SVD con `scikit-surprise`) para "Recomendadas para vos":**
   * `SVD(n_factors=100, n_epochs=40, reg_all=0.02, random_state=42)` sobre `(user_id, movie_id, rating)` de `reviews_clean`, excluyendo las reseñas anónimas.
   * Candidatas: películas con al menos 10 reseñas con usuario. Predicción vectorizada con `numpy` ($\mu + b_u + b_i + p_u q_i^T$), excluyendo lo ya visto. Top-30 por usuario, con *fallback* al Nivel 0.
   * **Re-ranking de variedad:** se ordena por $\mu + b_u + 0.5\,b_i + p_u q_i^T$; restar la mitad del sesgo de película sube la cobertura del Top-12 de 30 % a 52 % y baja el solapamiento entre usuarios (Jaccard) de 0,25 a 0,07 (`docs/recommender-evaluation.md`).
4. **Persistencia de artefactos (única fuente de verdad: MongoDB, sin volúmenes extra):**
   * `recs_similar`: `{ _id: movie_id, ids: [...] }`
   * `recs_user`: `{ _id: user_id, ids: [...], strategy: "svd" }`
   * `recs_meta`: `{ _id: "current", schemaVersion, fingerprint: { curationCompletedAt, reviewsCount, reviewsMaxUpdatedAt }, builtAt, counts, baseline, metrics }`
5. **Votos nuevos:**
   * Cada request de usuario filtra lo que ya calificó (consulta indexada a `reviews_clean` por `user_id`).
   * Cada `RETRAIN_INTERVAL_MIN` (por defecto 10), solo si cambió la cantidad o `max(updatedAt)` de `reviews_clean` (así un cambio de voto también cuenta), se reentrena lo colaborativo en segundo plano, con intercambio atómico en RAM y actualización de los artefactos.
6. **Endpoints internos FastAPI (red `internal_net`, puerto `8000`, sin publicar):**
   * `GET /health`
   * `GET /recommendations/user/{user_id}?limit=12`
   * `GET /recommendations/similar/{movie_id}?limit=12`
   * Respuesta única: `{ "movie_ids": [...], "strategy": "svd" | "baseline" | "content" }`; `limit` acotado a 30. Usuario o película desconocidos responden 200 (baseline o lista vacía).

---

## 7. Contrato GraphQL (`graphql-api`) y Diseño de Frontend

### Schema GraphQL principal

```graphql
enum SystemLifecycleStatus {
  INITIALIZING
  CLEANING
  INDEXING
  READY
}

enum MovieSortBy {
  POPULARITY
  RATING
  YEAR_DESC
  TITLE_ASC
}

type SystemStatus {
  status: SystemLifecycleStatus!
  curationCompleted: Boolean!
  progress: Int
  stageDetail: String
}

type UserProfile {
  userId: String!
  userName: String!
}

type ImdbInfo {
  id: Int
  rating: Float
  votes: Int
}

type AwardsInfo {
  wins: Int
  nominations: Int
  text: String
}

type MovieSummary {
  id: ID!
  title: String!
  year: Int
  genres: [String!]!
  poster: String
  rated: String
  imdb: ImdbInfo
  communityRating: Float
  reviewCount: Int!
}

type Review {
  id: ID!
  userId: String!
  userName: String!
  rating: Int!
  comment: String!
  date: String!
  source: String!
}

type MovieDetail {
  id: ID!
  title: String!
  year: Int
  runtime: Int
  rated: String
  genres: [String!]!
  directors: [String!]!
  cast: [String!]!
  writers: [String!]!
  countries: [String!]!
  languages: [String!]!
  plot: String
  fullplot: String
  poster: String
  metacritic: Int
  imdb: ImdbInfo
  awards: AwardsInfo
  communityRating: Float
  reviews(page: Int = 1, limit: Int = 10, prioritizeUserId: String): ReviewPage!
  similarMovies(limit: Int = 10): [MovieSummary!]!
}

type AuditMetrics {
  moviesDeduplicated: Int!
  yearsNormalized: Int!
  runtimesFixed: Int!
  genresNormalized: Int!
  imdbRatingsFixed: Int!
  imdbVotesNormalized: Int!
  titlesTrimmed: Int!
  spamReviewsPurged: Int!
  datesNormalized: Int!
  orphanReviewsRemoved: Int!
  duplicateVotesResolved: Int!
  ratingsCastFromString: Int!
  usersAnonymized: Int!
  ratingsImputedByLlm: Int!
  ratingsUnresolved: Int!
}

type AuditSummary {
  moviesInitial: Int!
  moviesFinal: Int!
  reviewsInitial: Int!
  reviewsFinal: Int!
  metrics: AuditMetrics!
  completedAt: String
}

input ChatTurnInput {
  role: String!
  content: String!
}

type Query {
  systemStatus: SystemStatus!
  users(search: String, limit: Int = 50): [UserProfile!]!
  genres: [String!]!
  movies(search: String, genre: String, sortBy: MovieSortBy = POPULARITY, page: Int = 1, limit: Int = 20): MoviePage!
  movie(id: ID!): MovieDetail
  recommendedMovies(userId: String!, limit: Int = 12): [MovieSummary!]!
  userReviews(userId: String!, page: Int = 1, limit: Int = 15): UserReviewPage!
  auditSummary: AuditSummary!
  auditDetails(category: String, page: Int = 1, limit: Int = 25): AuditDetailPage!
  translateMovie(movieId: ID!, targetLang: String = "es", reviewsPage: Int = 1, reviewsLimit: Int = 10, prioritizeUserId: String): TranslatedMovie!
}

type Mutation {
  submitReview(
    userId: String!
    userName: String!
    movieId: ID!
    rating: Int!
    comment: String!
  ): SubmitAck!
  askCinephile(message: String!, userId: String, history: [ChatTurnInput!]): CinephileReply!
}
```

### Referencia Visual (`docs/design/`) y Flujo de Implementación Frontend
* **Fuente visual:** Antes de maquetar `frontend/`, se deben revisar las pantallas exportadas desde Figma en `docs/design/` (Home/Catálogo, Estado *Cold Start*, Detalle de Película + Reseñas y Chat Cinéfilo) junto con `docs/design/pautas-de-diseno.md` (paleta de colores, tipografía y lineamientos de `/audit`).
* **Fase `05-frontend` (UI + integración GraphQL directa):**
  * Implementar la interfaz responsiva en React + Tailwind CSS replicando fielmente los mockups de `docs/design/`, conectada directamente a `graphql-api` mediante Apollo Client (`VITE_GRAPHQL_URL`, por defecto `http://localhost:4000/graphql`).
  * Implementar exploración del catálogo (`Query.movies`, `Query.genres`), ficha de detalle (`Query.movie`), selector de identidad de usuario (`usr_0001` a `usr_2000` mostrando `userId` y `userName` obtenidos mediante `Query.users`) y carruseles de recomendaciones (`Query.recommendedMovies`, `MovieDetail.similarMovies`).
  * Implementar polling cada 2.5s a `Query.systemStatus`: mientras no sea `READY`, permitir explorar catálogo, ver carátulas, sinopsis y reseñas previas, pero mostrar banner de aviso y deshabilitar recomendaciones y el formulario de voto/reseña (`Mutation.submitReview`).
  * Implementar la ruta oculta `/audit` (sin enlaces en navbar ni footer) consumiendo `Query.auditSummary` y `Query.auditDetails`, mostrando métricas macro y detalle antes/después con justificaciones de Gemini.
  * Conectar traducción dinámica al español (`Query.translateMovie`, preservando títulos originales) y chat cinéfilo interactivo (`Mutation.askCinephile`) respaldado por el catálogo limpio vía `graphql-api`.
  * Configurar `frontend/Dockerfile` y el servicio `frontend` en `docker-compose.yml` aislado únicamente en `public_net`.