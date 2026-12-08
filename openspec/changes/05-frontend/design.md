## Context

Ver `proposal.md` para la motivación y alcance. El backend completo (`mongodb`, `rabbitmq`, `graphql-api`, `ingestion-worker`, `curation-agent` y `recommender`) ya se encuentra implementado y operativo. `graphql-api` expone su schema en `http://localhost:4000/graphql` con `cors()` habilitado globalmente, lectura dual (crudo en Cold Start / curado en `READY`) y resolvers defensivos.

Restricciones obligatorias del proyecto (`AGENTS.md`, `docs/architecture.md` y `docs/design/`):
- Stack cerrado: React + Tailwind CSS + Apollo Client (sin acceso directo a BD ni claves LLM en el cliente).
- Fidelidad visual a las 8 capturas de `docs/design/` y paleta/tipografía de `docs/design/pautas-de-diseno.md` (`#0B0D12`, `#151922`, `#1E2433`, `#262C3A`, `#E50914`, `#F59E0B`, `#292011`, `#10B981`, `#8B5CF6`, `Inter`, `JetBrains Mono`).
- La ruta `/audit` no posee captura Figma: sigue la misma línea visual dark y se mantiene oculta de toda navegación pública.
- Contenedor `frontend` aislado exclusivamente en `public_net`, sin resolución DNS ni conectividad hacia `internal_net`.

## Goals / Non-Goals

**Goals:**
- Construir `frontend/` como una SPA limpia, responsiva y modular sobre Vite + React + Tailwind CSS + Apollo Client + React Router, conectada directamente al contrato real de `services/graphql-api/src/schema.js`.
- Diseñar la arquitectura de carpetas y el plan de tareas en **bloques verticales independientes** para implementar y verificar de a partes sin sobrecargar el contexto ni introducir regresiones.
- Manejar con fluidez la transición *Cold Start* → `READY` mediante polling cada 2.5 s de `Query.systemStatus`, habilitando automáticamente recomendaciones y reseñas sin recargar la página.
- Empaquetar la aplicación en un contenedor `nginx:alpine` ligero con fallback SPA y aislamiento estricto en `public_net`.

**Non-Goals:**
- Modificar el schema GraphQL o los microservicios backend existentes (`graphql-api`, `ingestion-worker`, `curation-agent`, `recommender`).
- Crear capas de datos mockeados temporales.
- Implementar autenticación real con contraseñas o sesiones backend (el selector de identidad simula usuarios del catálogo `usr_0001`..`usr_2000`).

## Decisions

### 1. Vite + React (JSX ESM) + Tailwind CSS + Apollo Client + React Router + Lucide
- **Decisión:** Usar Vite con React en JavaScript ESM (`.jsx`/`.js`), Tailwind CSS v3 (o v4 con configuración CSS limpia), `@apollo/client` + `graphql`, `react-router-dom` y `lucide-react` para iconografía.
- **Justificación:** Todo el resto de los servicios Node.js del repositorio (`graphql-api`, `ingestion-worker`, `curation-agent`) utilizan JavaScript ESM sin TypeScript; mantener el mismo criterio reduce configuración y acelera iteraciones. `lucide-react` reproduce con exactitud los íconos lineales de las capturas Figma (lupa, filtros, estrellas, candado, destellos, flechas, envío) con mínimo peso.
- **Alternativas consideradas:** Next.js (excesivo para SPA estática aislada en Nginx y podría inducir lógica SSR innecesaria) o TypeScript (añadiría generación de tipos GraphQL que no aporta en esta etapa frente a la claridad del schema ya cerrado).

### 2. Gestión de Estado Global: Contextos Livianos + Cache Apollo
- **Decisión:**
  - `SystemStatusContext`: ejecuta `useQuery(GET_SYSTEM_STATUS, { pollInterval: 2500, fetchPolicy: 'network-only' })`. Cuando el estado transiciona de distinto de `READY` a `READY`, dispara `client.refetchQueries({ include: 'active' })` (y detiene o reduce el polling a un intervalo más relajado solo si se desea, o mantiene 2.5 s liviano según `architecture.md` para detectar reinicios) de modo que recomendaciones, catálogo curado y formularios se actualicen solos.
  - `UserContext`: carga los perfiles iniciales desde `Query.users(limit: 50)` y persiste `{ userId, userName }` en `localStorage` (por defecto el primer perfil disponible o `usr_0937` si está presente). El selector en navbar ejecuta búsqueda remota `Query.users(search, limit: 50)` con debounce para acceder a cualquiera de los 2.000 usuarios.
  - *"Mi lista"* (`WatchlistContext` o dentro de `UserContext`): persistida en `localStorage` por `userId` (`dcic_flix_watchlist_<userId>`), dando funcionalidad real a los botones *"+ Agregar a mi lista"* y *"Mi lista"* presentes en las capturas sin alterar el backend.
- **Alternativas consideradas:** Redux/Zustand (dependencia innecesaria teniendo Apollo Client + 2 contextos simples).

### 3. Alineación Fiel entre Capturas Figma y Contrato GraphQL Real
Al contrastar las 8 capturas de `docs/design/` contra `services/graphql-api/src/schema.js`, se documentan estos ajustes explícitos para evitar campos ficticios:
- **Badge en *"Recomendadas para vos"*:** Las capturas muestran `"98% para vos"`. Como `MovieSummary` no retorna un porcentaje de afinidad, se muestra un badge honesto con la posición del ranking (`✦ Recomendada #1`, `#2`, ...) o `✦ Para vos`.
- **Metadatos en tarjetas del catálogo:** Las capturas muestran duración (`1 h 40 min`), pero `runtime` existe únicamente en `MovieDetail` y no en `MovieSummary`. En la grilla de catálogo se muestran `year` y `rated` (o cantidad de reseñas `reviewCount` cuando corresponda), manteniendo la estética limpia de dos líneas sin realizar consultas N+1.
- **Chat Cinéfilo IA:** Las capturas tienen etiquetas de prototipo (`DEMO` y `"Demo visual - Respuestas locales"`). En la implementación real se eliminan esos textos y se muestra `"Conectado al catálogo curado · Gemini"` (o `"Conectado al catálogo · Gemini"` en Cold Start) consumiendo `Mutation.askCinephile`.
- **Ordenamiento del catálogo:** `Query.movies` ya ordena por popularidad (`imdb.votes DESC`). El control visual muestra `Popularidad` (por defecto del catálogo) sin simular filtros no soportados por el backend.

### 4. Estructura Modular para Implementación por Partes
Organizar `frontend/src/` en módulos pequeños y autocontenidos permite implementar y probar cada bloque de forma independiente:

```text
frontend/
├── Dockerfile
├── nginx.conf
├── index.html                 # Carga Google Fonts (Inter + JetBrains Mono)
├── package.json
├── vite.config.js
└── src/
    ├── main.jsx               # ApolloProvider + BrowserRouter + Providers
    ├── App.jsx                # Rutas /, /movie/:id, /audit + CinephileDrawer global (oculto en /audit)
    ├── index.css              # Directivas Tailwind + tokens/estilos base dark
    ├── apollo/
    │   └── client.js          # HttpLink hacia VITE_GRAPHQL_URL + InMemoryCache
    ├── graphql/
    │   ├── queries.js         # systemStatus, users, genres, movies, movie, recommendedMovies, auditSummary, auditDetails, translateMovie
    │   └── mutations.js       # submitReview, askCinephile
    ├── context/
    │   ├── SystemStatusContext.jsx
    │   └── UserContext.jsx
    ├── components/
    │   ├── Navbar.jsx         # Logo, búsqueda (/), filtro géneros, UserSelector
    │   ├── UserSelector.jsx   # Dropdown buscable de usr_0001..usr_2000
    │   ├── ColdStartBanner.jsx
    │   ├── MoviePoster.jsx    # aspect-[2/3] + onError fallback con título
    │   ├── MovieCard.jsx      # Variantes: recommended (overlay) y catalog
    │   ├── StarRating.jsx     # Lectura e interactivo 1..5
    │   ├── Pagination.jsx
    │   └── CinephileDrawer.jsx # FAB + panel flotante de chat IA
    └── pages/
        ├── HomePage.jsx       # RecommendedSection + CatalogSection
        ├── MovieDetailPage.jsx # Hero, Synopsis + LLM translate, SimilarMovies, ReviewForm + ReviewsList
        └── AuditPage.jsx      # Ruta oculta /audit (KPIs + tabla filtrable/paginada)
```

### 5. Flujo de Traducción y Reseñas Asincrónicas en `/movie/:id`
- **Traducción (`Query.translateMovie`):** Se dispara bajo demanda (`useLazyQuery`) al hacer clic en *"Traducir al español"* o cambiar el idioma destino (`es`, `pt`, `fr`, `en`). Se conserva siempre `movie.title` (`originalTitle`) en el hero, se sustituyen `plot`/`fullplot` por los traducidos y se mapea un diccionario `reviewId -> translatedComment` sobre las reseñas mostradas. Un toggle *"Ver original"* restaura instantáneamente los textos en inglés sin perder la traducción en caché de sesión.
- **Envío asincrónico (`Mutation.submitReview`):** Al recibir `accepted: true`, se muestra confirmación inmediata en verde (`#10B981`) indicando que el voto y comentario fueron encolados para procesamiento asincrónico (mostrando el `eventId` resumido), se limpia el formulario y se agenda un `refetch` suave de la ficha (~1.5 s después) para reflejar la reseña cuando `ingestion-worker` termine de persistirla en `reviews_clean`.

### 6. Contenerización y Aislamiento de Red
- `frontend/Dockerfile` multi-stage:
  1. `node:20-alpine`: instala dependencias (`npm ci`), recibe `ARG VITE_GRAPHQL_URL=http://localhost:4000/graphql` como `ENV` durante `npm run build` y genera `dist/`.
  2. `nginx:alpine`: copia `dist/` a `/usr/share/nginx/html` y `nginx.conf` con `try_files $uri $uri/ /index.html;` para que recargas directas en `/audit` y `/movie/:id` devuelvan HTTP 200.
- En `docker-compose.yml`:
  - Servicio `frontend` con `ports: ["${FRONTEND_PORT:-3000}:80"]`, `depends_on: { graphql-api: { condition: service_healthy } }`, y `networks: [public_net]` exclusivamente.
  - Ninguna variable de entorno que mencione `MONGO`, `RABBITMQ`, `RECOMMENDER` ni `GEMINI`.

## Risks / Trade-offs

- **URL de GraphQL embebida en tiempo de build (`VITE_GRAPHQL_URL`):** Al ser una SPA estática en Nginx, Vite inyecta `VITE_GRAPHQL_URL` al compilar. → *Mitigación:* fijar default `http://localhost:4000/graphql` y permitir override mediante `build.args.VITE_GRAPHQL_URL` en `docker-compose.yml` (usando `${GRAPHQL_PORT:-4000}`).
- **Pósters externos caídos en *sample_mflix*:** Muchas URLs antiguas de Amazon/IMDb devuelven 404. → *Mitigación:* `MoviePoster` siempre captura `onError` y renderiza un póster tipográfico oscuro limpio con el título de la película y un ícono sutil, evitando imágenes rotas.
- **Latencia de traducción o falta de `GEMINI_API_KEY`:** Las operaciones LLM dependen de la API de Google y pueden demorar segundos o estar deshabilitadas. → *Mitigación:* spinners claros en el botón de traducción y en el chat, más manejo explícito del error GraphQL (`LLM_UNAVAILABLE`) sin romper la vista ni descartar datos originales.
- **Complejidad visual en una sola pasada:** Generar toda la SPA de golpe aumenta el riesgo de bugs de estado o detalles visuales omitidos. → *Mitigación:* dividir `tasks.md` en 6 bloques incrementales donde cada bloque compila y puede verificarse antes de pasar al siguiente.
