## 1. Estructura Base y Dependencias de los Microservicios

- [x] 1.1 Inicializar `services/graphql-api/package.json` (ESM, `@apollo/server`, `graphql`, `express`, `cors`, `mongoose`, `amqplib`, `ai`, `@ai-sdk/google`, `zod`) y `services/graphql-api/Dockerfile` basado en `node:20-alpine`. Verificar que el `package.json` es válido y las dependencias resuelven correctamente.
- [x] 1.2 Inicializar `services/ingestion-worker/package.json` (ESM, `amqplib`, `mongoose`, `zod`) y `services/ingestion-worker/Dockerfile` basado en `node:20-alpine`. Verificar que el `package.json` es válido y contiene solo las dependencias requeridas.

## 2. Implementación de `services/graphql-api` (API Gateway)

- [x] 2.1 Implementar `src/config.js`, `src/db.js` (conexión Mongoose y acceso a colecciones crudas/curadas/auditoría/estado) y `src/rabbitmq.js` (conexión resiliente `amqplib`, aserción de cola durable `user.interactions` y publicación `persistent: true`). Verificar sintaxis con `node --check`.
- [x] 2.2 Definir el schema GraphQL completo en `src/schema.js` alineado 1:1 con `docs/architecture.md` (incluyendo tipos de paginación, auditoría, traducción, chat y `SubmitAck`) y verificando que `user_email` no exista en ningún tipo expuesto. Verificar carga del schema sin errores de parseo.
- [x] 2.3 Implementar `src/resolvers.js` con lectura dual según `system_state` (mapeadores defensivos ante datos crudos corruptos en Cold Start vs. colecciones curadas en `READY`), exclusión explícita de `user_email`, `auditSummary`/`auditDetails`, delegación HTTP al recomendador (`src/recommenderClient.js`) con fallback controlado y `Mutation.submitReview` publicando exclusivamente en RabbitMQ (bloqueada fuera de `READY`). Verificar sintaxis y reglas de validación.
- [x] 2.4 Implementar `src/llm.js` (`translateMovie` preservando el título original y `askCinephile` con contexto del catálogo en MongoDB mediante Vercel AI SDK + `@ai-sdk/google` + Zod, con degradación controlada si falta `GEMINI_API_KEY`) y el punto de entrada `src/index.js` con Express, Apollo Server en `/graphql` y `GET /health`. Verificar arranque local o sintaxis sin errores.

## 3. Implementación de `services/ingestion-worker`

- [x] 3.1 Implementar `src/processor.js` con validación Zod del payload de `user.interactions`, upsert idempotente en `reviews_clean` (`source: "USER_LIVE"`) y recálculo agregado de `communityStats` (`avgRating`, `reviewCount`) en `movies_clean`. Verificar sintaxis con `node --check`.
- [x] 3.2 Implementar `src/index.js` con conexión resiliente a MongoDB y RabbitMQ, aserción de cola durable `user.interactions`, `channel.prefetch(10)`, `channel.ack` manual únicamente post-escritura y manejo diferenciado de `nack` (`requeue: true` ante errores transitorios, `requeue: false` ante payloads inválidos). Verificar sintaxis con `node --check`.

## 4. Orquestación Docker Compose y Verificación End-to-End

- [x] 4.1 Actualizar `docker-compose.yml` y `.env.example`/`.env` agregando `graphql-api` (`public_net` + `internal_net`, puerto `4000`, `healthcheck` HTTP en `/health`) e `ingestion-worker` (únicamente `internal_net`, sin puertos), ambos dependiendo de `mongodb` y `rabbitmq` en estado `service_healthy`. Verificar con `docker compose config`.
- [x] 4.2 Construir y levantar el stack completo con `docker compose up -d --build`, verificar que `mongodb`, `rabbitmq` y `graphql-api` reporten estado `healthy` y que `ingestion-worker` quede suscrito a `user.interactions`.
- [x] 4.3 Ejecutar pruebas end-to-end contra `http://localhost:4000/graphql`: (a) `systemStatus`, `movies`, `movie`, `users` y `auditSummary` en Cold Start comprobando ausencia de `user_email` y bloqueo de `submitReview`; (b) prueba controlada de ingesta asincrónica (`submitReview` -> RabbitMQ `user.interactions` -> `ingestion-worker` -> upsert en `reviews_clean` + recálculo de `communityStats` en `movies_clean`), limpiando los documentos temporales de prueba al finalizar para dejar la base lista para Fase 3.
