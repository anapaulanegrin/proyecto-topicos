## Why

Con la infraestructura base (`mongodb` y `rabbitmq`) operativa, DCIC-Flix26 necesita su único API Gateway (`graphql-api`) para exponer el catálogo, los perfiles de usuario, el estado del ciclo de vida y la auditoría sin romper el aislamiento de red, junto con el microservicio `ingestion-worker` para procesar votos y reseñas de forma completamente asincrónica a través de RabbitMQ. Implementar ambos módulos ahora establece los contratos públicos e internos sobre los cuales trabajarán el agente de curación (Fase 3), el recomendador (Fase 4) y el frontend (Fase 5).

## What Changes

- Creación del microservicio `services/graphql-api` (Node.js + Express + `@apollo/server` + Mongoose + `amqplib` + Vercel AI SDK `@ai-sdk/google` + `zod`):
  - Exposición del schema GraphQL completo definido en `docs/architecture.md` (`/graphql`) y endpoint de salud (`/health`).
  - Resolvers conscientes de la máquina de estados (`system_state`): lectura defensiva sobre colecciones crudas (`movies`, `reviews`) mientras `status != "READY"`, y lectura sobre colecciones curadas (`movies_clean`, `reviews_clean`) cuando `status == "READY"`, excluyendo siempre `user_email`.
  - Delegación HTTP hacia `recommender` para `recommendedMovies` y `similarMovies` en estado `READY` (y retorno controlado `[]` mientras no esté listo).
  - Resolvers de auditoría (`auditSummary`, `auditDetails`) leyendo `audit_logs` y `audit_details`.
  - `Mutation.submitReview` estrictamente desacoplada: valida el estado `READY` y los parámetros, y publica un mensaje persistente en la cola durable `user.interactions` de RabbitMQ sin escribir nunca en MongoDB.
  - Resolvers LLM con Gemini (`Query.translateMovie` preservando títulos originales y `Mutation.askCinephile` respaldado por el catálogo en MongoDB).
  - Dockerfile propio y conexión a las dos subredes (`public_net` e `internal_net`) en `docker-compose.yml` con `healthcheck`.
- Creación del microservicio `services/ingestion-worker` (Node.js + `amqplib` + Mongoose):
  - Consumidor resiliente de la cola durable `user.interactions` con `prefetch(10)`.
  - Persistencia en MongoDB mediante upsert en `reviews_clean` (`source: "USER_LIVE"`) y recálculo atómico de `communityStats` (`avgRating`, `reviewCount`) en `movies_clean`.
  - Confirmación manual (`channel.ack`) ejecutada únicamente después de confirmar la persistencia en MongoDB, con manejo diferenciado de errores transitorios vs. mensajes malformados.
  - Dockerfile propio y despliegue exclusivamente en `internal_net` (sin puertos expuestos) en `docker-compose.yml`.
- Actualización de `docker-compose.yml` y `.env.example` para orquestar `graphql-api` e `ingestion-worker` dependiendo de los healthchecks de `mongodb` y `rabbitmq`.

## Capabilities

### New Capabilities
- `graphql-api`: Define el contrato del API Gateway GraphQL, lectura dual según el ciclo de vida (Cold Start defensivo vs. catálogo curado), privacidad de campos sensibles, publicación de interacciones en RabbitMQ, auditoría, delegación de recomendaciones y resolvers LLM.
- `async-ingestion`: Define la ingesta asincrónica de reseñas a través de la cola durable `user.interactions`, el procesamiento confiable en `ingestion-worker`, el recálculo de estadísticas comunitarias y la confirmación manual post-escritura.

### Modified Capabilities
<!-- No existing capabilities have requirement changes in this phase -->

## Impact

- `services/graphql-api/`: Nuevo microservicio Node.js con Dockerfile, schema GraphQL, modelos Mongoose, productor RabbitMQ y clientes HTTP/LLM.
- `services/ingestion-worker/`: Nuevo microservicio consumidor Node.js con Dockerfile, consumidor `amqplib` y lógica de escritura/agregación en MongoDB.
- `docker-compose.yml`: Incorporación de los servicios `graphql-api` (`public_net`, `internal_net`, healthcheck) e `ingestion-worker` (`internal_net`).
- `.env.example` / `.env`: Variables de conexión interna (`RECOMMENDER_URL`, `GEMINI_MODEL`, etc.).
