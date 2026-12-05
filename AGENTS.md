# AGENTS.md — Reglas de Desarrollo del Proyecto DCIC-Flix26

Este repositorio implementa el Proyecto Final de Tópicos Avanzados de Desarrollo Web (2026). Todo agente de código (Antigravity / OpenCode) y toda propuesta de OpenSpec debe cumplir estrictamente las reglas de este archivo.

## 1. Fuentes de Verdad Obligatorias

Antes de proponer (`/opsx:propose`) o implementar (`/opsx:apply`) cualquier módulo, **debes leer**:

1. `docs/architecture.md`: Define la topología exacta, esquemas de MongoDB, contratos GraphQL/RabbitMQ/FastAPI, máquina de estados y algoritmos.
2. `docs/ENUNCIADO.md`: Consigna oficial de la cátedra.
3. `docs/design/` *(solo para el desarrollo de `frontend/`)*: Capturas exportadas desde Figma y especificaciones visuales (`pautas-de-diseno.md`) que definen el diseño exacto de la interfaz.

## 2. Stack Tecnológico Cerrado (Prohibido Agregar Herramientas Externas)

No instales ni introduzcas bases de datos, brokers, ORMs o frameworks fuera de los definidos en `docs/architecture.md`:

* **Infraestructura:** Docker Compose con imágenes oficiales de Docker Hub para `mongo` y `rabbitmq:4-management`.
* **Servidor GraphQL (API Gateway):** GraphQL con Apollo Server (`@apollo/server`) sobre Node.js + Express, utilizando Mongoose (lecturas MongoDB), `amqplib` (publicación en RabbitMQ) y Vercel AI SDK (`ai`, `@ai-sdk/google`, `zod`) dentro de sus resolvers.
* **Worker de Ingesta:** Node.js + `amqplib` + Mongoose.
* **Agente de Curación:** Node.js + MCP (`@modelcontextprotocol/sdk`, servidor MCP propio dentro del servicio, con acceso directo a MongoDB) + driver `mongodb` + `amqplib` + Vercel AI SDK (`ai`, `@ai-sdk/google`, `zod`). `graphql-api` no participa de la curación.
* **Motor de Recomendaciones:** Python 3.11+ + FastAPI + Uvicorn + Pydantic + `pymongo` + `pika` + `pandas` + `numpy` + `scikit-learn` + `scikit-surprise`.
* **Frontend:** React + Tailwind CSS + Apollo Client (sin conexiones directas a bases de datos ni claves API de LLM en el cliente).

## 3. Reglas Críticas de Arquitectura y Seguridad

1. **Aislamiento de Red (Mandatorio):**
   * El servicio `frontend` debe pertenecer **únicamente** a `public_net`.
   * `frontend` jamás debe tener variables de entorno, strings de conexión ni código que referencie a `mongodb`, `rabbitmq` o `recommender`. Toda comunicación pasa exclusivamente por `graphql-api`.
2. **Ingesta Asincrónica:**
   * `Mutation.submitReview` en `graphql-api` **nunca** escribe en MongoDB; debe publicar un mensaje persistente en la cola durable `user.interactions` de RabbitMQ.
   * `ingestion-worker` debe usar confirmación manual (`channel.ack`) recién después de confirmar la escritura en MongoDB.
3. **Baja Latencia en Recomendaciones (< 100 ms):**
   * Está **prohibido** entrenar modelos o calcular matrices de similitud dentro de un endpoint HTTP de FastAPI.
   * Toda indexación (Baseline IMDb, TF-IDF + similitud coseno con re-ranking híbrido, y SVD con `scikit-surprise`) se precomputa en segundo plano al recibir `catalog.cleaned` y se persiste en MongoDB (`recs_*`). En *warm start* con artefactos vigentes se cargan en memoria **sin reentrenar**.
   * `status: "READY"` lo escribe únicamente `recommender`, después de construir y persistir.
4. **Fidelidad al Diseño Visual (`docs/design/`):**
   * Al implementar el frontend, inspeccionar obligatoriamente todas las capturas PNG ubicadas en `docs/design/` antes de generar componentes.
   * Utilizar nombres de propiedades en los *mocks* iniciales que coincidan 1:1 con los tipos definidos en el schema GraphQL de `docs/architecture.md`.
5. **Calidad y Consistencia:**
   * No dejar código muerto, servicios sin usar ni puertos internos expuestos innecesariamente en `docker-compose.yml`.
   * Configurar `healthcheck` en `mongodb`, `rabbitmq`, `graphql-api` y `recommender`.
   * Mantener la ruta `/audit` oculta (sin links en barras de navegación o menús públicos).

## 4. Flujo de Trabajo con OpenSpec

Desarrollar de forma incremental por módulo siguiendo el orden de fases:

1. `01-infra-and-seed` (`docker-compose.yml`, redes, `mongodb` + `./dataset/`, `rabbitmq`).
2. `02-graphql-and-ingestion` (`services/graphql-api` y `services/ingestion-worker`).
3. `03-curation-agent` (`services/curation-agent` con MCP + reglas + Gemini).
4. `04-recommender-service` (`services/recommender` en Python + FastAPI).
5. `05a-frontend-ui` (Maquetado de `frontend/` en React + Tailwind replicando `docs/design/` con datos mockeados alineados al contrato GraphQL).
6. `05b-frontend-graphql` (Integración con Apollo Client, polling de `systemStatus`, funciones LLM, ruta `/audit` y `frontend/Dockerfile` en `public_net`).