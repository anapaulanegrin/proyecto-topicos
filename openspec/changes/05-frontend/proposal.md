## Why

Con las fases 1 a 4 completas (`mongodb`, `rabbitmq`, `graphql-api`, `ingestion-worker`, `curation-agent` y `recommender`), el backend de DCIC-Flix26 ya expone el contrato GraphQL completo y los datos curados/recomendados. Falta implementar la capa de presentación (`frontend/`) para que los usuarios y docentes puedan explorar el catálogo, alternar identidades, emitir reseñas asincrónicas, consumir recomendaciones de baja latencia, interactuar con las capacidades LLM (traducción y chat cinéfilo) e inspeccionar la auditoría de curación en `/audit`, completando así el stack de 7 contenedores en `docker compose up --build`.

Unificamos UI e integración GraphQL en una sola fase (`05-frontend`) porque el API Gateway ya está operativo: evitar datos mockeados descartables elimina desfasajes de contrato y permite planificar la construcción en incrementos verticales pequeños y verificables.

## What Changes

- Crear la aplicación SPA `frontend/` con **React + Vite + Tailwind CSS + Apollo Client + React Router**, conectada exclusivamente al endpoint GraphQL (`VITE_GRAPHQL_URL`, por defecto `http://localhost:4000/graphql`).
- Implementar la barra de navegación global (búsqueda con atajo `/`, filtro dinámico por géneros desde `Query.genres` y selector buscable de identidad `usr_0001`..`usr_2000` desde `Query.users`) sin enlaces a `/audit`.
- Implementar el monitoreo continuo de ciclo de vida (`Query.systemStatus` con polling cada 2.5 s) que, durante el arranque en frío (`status != READY`), muestra el banner de advertencia, bloquea las secciones de recomendación y deshabilita el envío de reseñas mientras mantiene navegables el catálogo, fichas y reseñas históricas.
- Implementar la página principal (`/`): sección *"Recomendadas para vos"* (`Query.recommendedMovies`), sección *"Explorar catálogo"* (`Query.movies` con búsqueda, filtro de género, paginación y filtro opcional de lista local *"Mi lista"*), replicando fielmente las capturas de `docs/design/` y `docs/design/pautas-de-diseno.md`.
- Implementar la vista de ficha de película (`/movie/:id`): cabecera hero con póster y metadatos técnicos (`Query.movie`), sinopsis con alternancia `Plot`/`Fullplot` y traducción dinámica multilingüe (`Query.translateMovie` preservando el título original), carrusel *"Películas similares"* (`MovieDetail.similarMovies`), formulario unificado de voto (1 a 5 estrellas) + comentario (`Mutation.submitReview` con confirmación inmediata de encolado asincrónico) y listado paginado de reseñas comunitarias sin exponer `user_email`.
- Implementar el panel flotante del **Asistente Cinéfilo IA** (`Mutation.askCinephile`) accesible desde el catálogo y fichas, mostrando recomendaciones con contexto y tarjetas navegables a `/movie/:id`.
- Implementar la ruta oculta `/audit` (sin diseño Figma; coherente con la paleta dark de la app) mostrando métricas macro (`Query.auditSummary`) y tabla paginada y filtrable por categoría con comparativa antes/después y justificaciones de Gemini (`Query.auditDetails`).
- Agregar `frontend/Dockerfile` (build multi-stage con Nginx + fallback SPA para `/movie/:id` y `/audit`) e incorporar el servicio `frontend` en `docker-compose.yml` conectado **únicamente** a `public_net`.

## Capabilities

### New Capabilities
- `frontend`: Interfaz web SPA de DCIC-Flix26 en React, Tailwind CSS y Apollo Client conectada al API Gateway GraphQL, incluyendo exploración del catálogo, selector de usuario, recomendaciones personalizadas y similares, manejo visual de Cold Start/Warm Start, envío asincrónico de reseñas, traducción multilingüe, asistente cinéfilo conversacional y ruta oculta de auditoría `/audit`.

### Modified Capabilities
- `infra-and-seed`: Incorpora el contenedor `frontend` en `docker-compose.yml` sirviendo la SPA en `FRONTEND_PORT` y aislado estrictamente en `public_net` sin conectividad ni resolución DNS hacia `internal_net`.

## Impact

- **Nuevo directorio:** `frontend/` (configuración Vite/Tailwind/Nginx, cliente Apollo, contextos de estado del sistema y usuario activo, componentes compartidos, páginas `/`, `/movie/:id` y `/audit`, drawer de chat IA, y `Dockerfile`).
- **Infraestructura:** `docker-compose.yml` agrega el servicio `frontend` en `public_net` con `depends_on: graphql-api (service_healthy)`.
- **Contratos consumidos (sin cambios en backend):** `Query.systemStatus`, `Query.users`, `Query.genres`, `Query.movies`, `Query.movie`, `Query.recommendedMovies`, `Query.auditSummary`, `Query.auditDetails`, `Query.translateMovie`, `Mutation.submitReview`, `Mutation.askCinephile`.
- **Seguridad y cumplimiento:** Sin claves API de LLM ni referencias a `mongodb`, `rabbitmq` o `recommender` en `frontend/`; sin exposición de `user_email`; ruta `/audit` oculta de toda navegación pública.
