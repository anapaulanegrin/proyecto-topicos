## Context

Una vez completada la Fase 1 (`01-infra-and-seed`), `mongodb` (con `dcic_flix` poblado con `movies` y `reviews` crudos) y `rabbitmq` corren en `internal_net` con volúmenes persistentes y healthchecks. La Fase 2 implementa el plano de acceso (`services/graphql-api`) y la ingesta asincrónica (`services/ingestion-worker`), cumpliendo estrictamente el stack y las restricciones de `docs/architecture.md` y `AGENTS.md`. Ver `proposal.md` para la motivación y las specs para los contratos normativos.

## Goals / Non-Goals

**Goals:**
- Implementar `services/graphql-api` como único API Gateway con `@apollo/server` sobre Express, Mongoose, `amqplib` y Vercel AI SDK (`ai`, `@ai-sdk/google`, `zod`).
- Implementar `services/ingestion-worker` como consumidor desacoplado de `user.interactions` con `amqplib` y Mongoose.
- Garantizar lectura defensiva durante *Cold Start* frente a todas las anomalías reales detectadas en `scripts/explore_dataset.py` (años tipo `"circa 1934"` / `"1981è"` / `-1994`, runtimes string o negativos, géneros string delimitados por `/`, `,` o `|`, ratings IMDb string o `""`, ratings de reviews `null` / `"4"` / `0` / `10` / `999`, fechas `"yesterday"` / `"circa 2023"`).
- Garantizar que `Mutation.submitReview` nunca escriba en MongoDB y publique mensajes persistentes en la cola durable `user.interactions`.
- Orquestar ambos microservicios en `docker-compose.yml` respetando el aislamiento de subredes y healthchecks.

**Non-Goals:**
- Implementar el agente de curación (`curation-agent`, Fase 3) ni el motor de recomendaciones en Python (`recommender`, Fase 4).
- Construir la interfaz web React (`frontend`, Fase 5).
- Exponer herramientas MCP desde `graphql-api` en esta fase (se evaluará/extenderá en Fase 3 según el diseño del agente).

## Decisions

### 1. Estructura de Código y Módulos ES (ESM) en Node.js 20
- **Decisión:** Utilizar Node.js 20 (`node:20-alpine`) con JavaScript ESM (`"type": "module"`) en ambos servicios, manteniendo código limpio, modular y sin paso de compilación innecesario que ralentice `docker compose up --build`.
- **Estructura `services/graphql-api/src/`:**
  - `index.js`: arranque de Express + Apollo Server + conexión a MongoDB/RabbitMQ + `GET /health` + shutdown ordenado.
  - `config.js`: lectura centralizada de variables de entorno.
  - `db.js`: conexión Mongoose y acceso a colecciones (`movies`, `reviews`, `movies_clean`, `reviews_clean`, `audit_logs`, `audit_details`, `system_state`).
  - `rabbitmq.js`: gestor de conexión/canal `amqplib` con reconexión automática, aserción de cola durable `user.interactions` y método `publishInteraction`.
  - `recommenderClient.js`: cliente HTTP nativo (`fetch` con `AbortSignal.timeout(2500)`) hacia `RECOMMENDER_URL`.
  - `llm.js`: wrappers con `ai` (`generateObject`, `generateText`), `@ai-sdk/google` y `zod` para `translateMovie` y `askCinephile`.
  - `schema.js`: definición completa de `typeDefs` alineada 1:1 con `docs/architecture.md`.
  - `resolvers.js`: implementación de `Query`, `Mutation` y field resolvers (`MovieDetail.reviews`, `MovieDetail.similarMovies`) con mapeadores defensivos.
- **Estructura `services/ingestion-worker/src/`:**
  - `index.js`: arranque, conexión Mongoose + RabbitMQ con reintentos, consumidor con `prefetch(10)` y manejo de señales (`SIGINT`/`SIGTERM`).
  - `processor.js`: validación de payload, upsert en `reviews_clean` (`source: "USER_LIVE"`) y agregación para actualizar `movies_clean.communityStats`.
- **Alternativas consideradas:** TypeScript compilado. Se elige ESM puro en Node 20 para agilizar los builds en Docker y mantener la base de código directa, verificando los contratos con Zod y el schema estricto de GraphQL.

### 2. Lectura Dual y Mapeadores Defensivos en Cold Start
- **Decisión:** Cada resolver de catálogo consulta primero `getLifecycleStatus()` (con caché corta en memoria de ~1s o lectura directa por `_id: "lifecycle"` indexado) para decidir si leer de `movies`/`reviews` o de `movies_clean`/`reviews_clean`. Los mapeadores normalizan al vuelo únicamente la representación de salida (sin mutar la BD cruda):
  - `year`: extrae los 4 dígitos (`/\d{4}/`) si es string o positivo si es negativo; `null` si es irrecuperable.
  - `runtime`: `parseInt` si es positivo; `null` si es `<= 0` o inválido.
  - `genres`: si es string, divide por `[/,|]/` y aplica `trim()`; si falta, `[]`.
  - `imdb.rating`: convierte a `Number` si está en `0..10`; `null` si es `""` o `NaN`.
  - `reviews`: en lectura cruda filtra o coacciona `rating` al rango `1..5` (omitiendo o normalizando `null` solo para lectura visual, o devolviendo solo reseñas con rating válido `1..5` en Cold Start para respetar `rating: Int!` del schema sin romper el cliente).
  - `user_email`: excluido explícitamente en la proyección MongoDB (`{ user_email: 0 }`) y ausente del schema GraphQL.
- **Alternativas consideradas:** Hacer los campos del schema más permisivos (`String` en vez de `Int`). Se descarta porque rompería el contrato GraphQL exacto de `docs/architecture.md` que consumirá el frontend.

### 3. Completitud del Schema GraphQL
- **Decisión:** Incluir los tipos de soporte referenciados en el schema de `docs/architecture.md` que estaban implícitos:
  - `MoviePage { items: [MovieSummary!]!, total: Int!, page: Int!, limit: Int!, totalPages: Int! }`
  - `ReviewPage { items: [Review!]!, total: Int!, page: Int!, limit: Int!, totalPages: Int! }`
  - `AuditMetrics` con los 11 contadores exactos de `docs/architecture.md` (`moviesDeduplicated`, `yearsNormalized`, `runtimesFixed`, `genresNormalized`, `imdbRatingsFixed`, `titlesTrimmed`, `spamReviewsPurged`, `datesNormalized`, `orphanReviewsRemoved`, `duplicateVotesResolved`, `ratingsImputedByLlm`).
  - `AuditDetail { id: ID!, entityType: String!, entityId: String!, category: String!, before: String, after: String, justification: String }` y `AuditDetailPage { items: [AuditDetail!]!, total: Int!, page: Int!, limit: Int!, totalPages: Int! }`.
  - `TranslatedMovie { movieId: ID!, originalTitle: String!, targetLang: String!, plot: String, fullplot: String, reviews: [TranslatedReview!]! }`.
  - `SubmitAck { accepted: Boolean!, eventId: String!, message: String! }`.
  - `CinephileReply { answer: String!, suggestedMovies: [MovieSummary!]! }`.
  - `Query.genres: [String!]!` para poblar el filtro de géneros del frontend sin escanear el catálogo desde el cliente.

### 4. Estrategia de `ack`/`nack` en `ingestion-worker`
- **Decisión:** Distinguir explícitamente errores permanentes (JSON inválido, schema Zod inválido, `ObjectId` inválido o `movie_id` inexistente en `movies_clean`) → `channel.nack(msg, false, false)` con log estructurado, de errores transitorios (fallo de red o timeout de MongoDB) → `channel.nack(msg, false, true)` tras breve backoff. `channel.ack(msg)` se llama estrictamente después de confirmar tanto el upsert en `reviews_clean` como la actualización de `communityStats` en `movies_clean`.
- **Alternativas consideradas:** `noAck: true` o `nack` siempre con `requeue: true`. Se descartan porque `noAck` pierde mensajes ante caídas y reencolar mensajes malformados genera bucles infinitos de CPU.

### 5. Integración LLM con Vercel AI SDK (`@ai-sdk/google`)
- **Decisión:** Usar `createGoogleGenerativeAI({ apiKey: process.env.GEMINI_API_KEY })` con modelo configurable (`GEMINI_MODEL`, default `gemini-2.5-flash`).
  - `translateMovie`: usa `generateObject` + Zod para devolver `{ plot, fullplot, reviews: [{ id, comment }] }` preservando `originalTitle` directamente desde MongoDB (sin pasarlo a traducción).
  - `askCinephile`: extrae palabras clave de la pregunta del usuario para recuperar un conjunto relevante de películas desde MongoDB (usando búsqueda regex/texto sobre `title`, `genres`, `plot`, `directors`, `cast` + historial reciente del `userId` si se provee) e inyecta ese contexto en el prompt de Gemini para evitar alucinaciones fuera del catálogo.

## Risks / Trade-offs

- **[Riesgo] `movies_clean` y `reviews_clean` aún no existen durante las pruebas de Fase 2 (porque `curation-agent` se construye en Fase 3)** → **Mitigación:** En Cold Start natural, `graphql-api` sirve las colecciones crudas `movies` y `reviews` y bloquea `submitReview`. Para verificar de punta a punta el circuito RabbitMQ → `ingestion-worker` → MongoDB en esta fase, el test de integración de Fase 2 puede insertar temporalmente un documento de prueba en `movies_clean` y `system_state` (`READY`), ejecutar `submitReview`, comprobar la persistencia y el recálculo de `communityStats`, y luego limpiar esos documentos temporales para dejar la BD lista para la Fase 3.
- **[Riesgo] `rabbitmq` puede demorar unos segundos extra en aceptar canales AMQP tras pasar `ping`** → **Mitigación:** Implementar bucle de reintentos con backoff exponencial en el inicio de ambos servicios (`graphql-api` e `ingestion-worker`).
- **[Riesgo] `GEMINI_API_KEY` vacía en entornos sin clave configurada** → **Mitigación:** Validar presencia de la clave antes de invocar al SDK y devolver un `GraphQLError` claro con código `LLM_UNAVAILABLE`, permitiendo que el resto del API Gateway funcione normalmente.
