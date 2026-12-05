## Why

El catálogo semilla de DCIC-Flix26 contiene anomalías deliberadas (películas duplicadas, tipos corruptos, spam, reseñas huérfanas, votos repetidos y ratings ausentes o fuera de rango). Con el API Gateway y la ingesta asincrónica ya operativos (Fase 2), falta el componente que produce las colecciones curadas `movies_clean` y `reviews_clean`, la auditoría que consume `/audit` y la señal `catalog.cleaned` que habilitará al recomendador (Fase 4).

## What Changes

- Creación del microservicio `services/curation-agent` (Node.js ESM + `@modelcontextprotocol/sdk` + driver `mongodb` + `amqplib` + Vercel AI SDK `ai`, `@ai-sdk/google`, `zod`):
  - Servidor MCP propio (transporte stdio, proceso hijo del agente) con herramientas validadas por Zod como único camino de lectura y escritura sobre MongoDB.
  - Gestión del ciclo de vida sobre `system_state`: *warm start* sin reprocesar ni gastar tokens (republicando `catalog.cleaned` si el estado sigue en `INDEXING`), *cold start* o recuperación tras caída con reconstrucción total de las colecciones derivadas.
  - Reglas determinísticas R1–R8 (deduplicación, tipos, géneros, ratings/votos IMDb y títulos, spam, fechas, huérfanas, votos repetidos).
  - Imputación de ratings con Gemini por lotes de 25, con guardrail, reintentos y degradación controlada sin clave de API.
  - Generación de `movies_clean`, `reviews_clean`, `audit_logs` y `audit_details` compatibles con `graphql-api` e `ingestion-worker`, que no se modifican.
  - Publicación persistente de `CATALOG_CLEANED` en la cola durable `catalog.cleaned` y finalización con código `0`.
- Actualización de `docker-compose.yml` agregando `curation-agent` solo en `internal_net`, sin puertos, con `restart: on-failure`.
- `hostname: rabbitmq` en el servicio `rabbitmq`, para no perder colas durables al recrear el contenedor.
- Nota en `README.md` sobre la limitación de re-imputación sin `GEMINI_API_KEY`.
- Extensión de `scripts/explore_dataset.py` con los conteos esperados según las reglas R1–R8, usados como oráculo de verificación.
- `docs/architecture.md` y `AGENTS.md`: el agente usa un servidor MCP interno propio con acceso directo a MongoDB; `graphql-api` no participa de la curación (corrección ya aplicada junto con esta propuesta).

## Capabilities

### New Capabilities
- `curation-agent`: Define el ciclo de vida de la curación, el servidor MCP interno, las reglas de saneamiento R1–R8, la imputación de ratings con LLM, los esquemas de salida curados y de auditoría, y la notificación `catalog.cleaned`.

### Modified Capabilities
- `infra-and-seed`: se agrega el requisito de conservar las colas de RabbitMQ ante la recreación del contenedor.

## Impact

- `services/curation-agent/`: Nuevo microservicio Node.js con Dockerfile, servidor y cliente MCP, reglas, integración LLM, auditoría y publicación en RabbitMQ.
- `docker-compose.yml`: Incorporación del servicio `curation-agent` y `hostname` fijo en `rabbitmq`.
- `scripts/explore_dataset.py`: Nueva sección de conteos esperados post-reglas.
- `README.md`: Nota sobre la imputación sin clave de API.
- MongoDB: Nuevas colecciones `movies_clean`, `reviews_clean`, `audit_logs`, `audit_details`, `system_state`. Las colecciones crudas `movies` y `reviews` no se modifican.
- Sin cambios en `services/graphql-api` ni `services/ingestion-worker`.
