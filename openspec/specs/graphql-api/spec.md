# graphql-api Specification

## Purpose

Define el contrato operativo, de seguridad y de resiliencia del único API Gateway GraphQL (`graphql-api`) de DCIC-Flix26, mediando todas las lecturas del catálogo, perfiles, auditoría, recomendaciones, funciones LLM y publicación de interacciones en RabbitMQ.

## Requirements

### Requirement: Aislamiento de Red y Healthcheck del API Gateway
El servicio `graphql-api` SHALL operar como puente entre `public_net` e `internal_net`, exponiendo su endpoint GraphQL (`/graphql`) y un endpoint de salud (`/health`) monitoreado mediante healthcheck de Docker.

#### Scenario: Verificación de salud del API Gateway
- **WHEN** se consulta el endpoint HTTP `GET /health` del servicio `graphql-api`
- **THEN** el servicio responde con estado HTTP 200 indicando conectividad saludable con MongoDB y RabbitMQ, o estado 503 si alguna dependencia crítica no está disponible.

### Requirement: Consulta de Estado del Ciclo de Vida
El sistema SHALL exponer `Query.systemStatus` devolviendo `{ status, curationCompleted }` desde el documento `lifecycle` de `system_state`, retornando `{ status: "INITIALIZING", curationCompleted: false }` cuando dicho documento aún no exista.

#### Scenario: Consulta durante arranque en frío sin documento de estado
- **WHEN** un cliente ejecuta `Query.systemStatus` antes de que el agente de curación inicialice `system_state`
- **THEN** el sistema responde `{ status: "INITIALIZING", curationCompleted: false }` sin producir errores.

### Requirement: Lectura Dual de Catálogo y Reseñas con Resolvers Defensivos
El API Gateway SHALL servir `Query.movies`, `Query.movie` y `Query.users` desde las colecciones crudas (`movies`, `reviews`) mientras `systemStatus.status` sea distinto de `READY`, y desde las colecciones curadas (`movies_clean`, `reviews_clean`) cuando el estado sea `READY`. Durante la lectura cruda, el sistema SHALL tolerar tipos corruptos (años o duraciones en texto/negativos, géneros delimitados como string, ratings fuera de rango o nulos, fechas heterogéneas) sin fallar la serialización GraphQL.

#### Scenario: Exploración del catálogo durante Cold Start con datos corruptos
- **WHEN** el estado del sistema es distinto de `READY` y un cliente consulta `Query.movies` o `Query.movie` sobre registros con campos corruptos
- **THEN** el API Gateway devuelve los registros con tipos válidos conforme al schema GraphQL sin arrojar errores de validación de tipos.

#### Scenario: Búsqueda y filtrado del catálogo en estado READY
- **WHEN** el estado del sistema es `READY` y un cliente consulta `Query.movies(search, genre, page, limit)`
- **THEN** el API Gateway consulta `movies_clean` aplicando filtros por título y género junto con la paginación solicitada.

### Requirement: Privacidad de Datos de Usuario
El API Gateway SHALL excluir `user_email` de todas las consultas y tipos GraphQL expuestos (`UserProfile` y `Review`).

#### Scenario: Consulta de perfiles y reseñas sin exposición de correo electrónico
- **WHEN** un cliente consulta `Query.users` o `MovieDetail.reviews`
- **THEN** las respuestas contienen `userId` y `userName`, y nunca incluyen el campo `user_email`.

### Requirement: Delegación de Recomendaciones según Ciclo de Vida
El API Gateway SHALL devolver arreglos vacíos en `Query.recommendedMovies` y `MovieDetail.similarMovies` mientras `systemStatus.status` sea distinto de `READY`. Cuando el estado sea `READY`, SHALL delegar las consultas vía HTTP al servicio interno `recommender`, interpretando únicamente la respuesta `{ movie_ids, strategy }`, solicitando como máximo 30 resultados, y SHALL resolver los documentos completos desde `movies_clean` respetando el orden recibido.

#### Scenario: Recomendaciones bloqueadas en Cold Start
- **WHEN** el estado del sistema es distinto de `READY` y se consulta `Query.recommendedMovies` o `MovieDetail.similarMovies`
- **THEN** el API Gateway retorna `[]` sin intentar contactar al motor de recomendaciones.

#### Scenario: Delegación en estado READY con degradación controlada
- **WHEN** el estado del sistema es `READY` y el servicio `recommender` no está disponible o excede el tiempo de espera
- **THEN** el API Gateway maneja el fallo de forma controlada sin caer el proceso ni romper el resto de la consulta de la película.

#### Scenario: Resolución de la respuesta del recomendador
- **WHEN** el estado es `READY` y el recomendador responde una lista de `movie_ids`
- **THEN** el API Gateway devuelve esas películas en el mismo orden, omitiendo las que no existan en `movies_clean`.

#### Scenario: Límite mayor al máximo
- **WHEN** un cliente pide más de 30 recomendaciones
- **THEN** el API Gateway solicita 30 al recomendador.

### Requirement: Consulta de Auditoría de Curación
El API Gateway SHALL exponer `Query.auditSummary` y `Query.auditDetails(category, page, limit)` leyendo desde las colecciones `audit_logs` y `audit_details`, devolviendo valores en cero o listas vacías cuando aún no se haya completado ninguna curación.

#### Scenario: Consulta de auditoría antes de la curación
- **WHEN** no existe el documento `summary` en `audit_logs` y un cliente consulta `Query.auditSummary`
- **THEN** el sistema responde un resumen válido con contadores en `0` y `completedAt: null`.

### Requirement: Publicación Asincrónica de Reseñas sin Escritura Directa en Base de Datos
`Mutation.submitReview` SHALL rechazar nuevas interacciones mientras `systemStatus.status` sea distinto de `READY` y validar que `rating` esté en el rango entero `1..5` y `comment` no esté vacío. Ante una interacción válida, SHALL publicar un mensaje persistente en la cola durable `user.interactions` de RabbitMQ y devolver `SubmitAck`, sin escribir nunca en MongoDB.

#### Scenario: Envío de reseña bloqueado durante Cold Start
- **WHEN** `systemStatus.status` es distinto de `READY` y un cliente invoca `Mutation.submitReview`
- **THEN** la mutación devuelve un error indicando que el catálogo aún no está listo y no publica ningún mensaje en RabbitMQ.

#### Scenario: Envío exitoso de reseña en estado READY
- **WHEN** `systemStatus.status` es `READY` y un cliente invoca `Mutation.submitReview` con `rating` entre 1 y 5 y comentario válido
- **THEN** el API Gateway publica el evento JSON persistente con `eventId` UUID v4 en la cola `user.interactions` sin escribir en MongoDB y retorna `{ accepted: true, eventId, message }`.

#### Scenario: Rechazo de calificación fuera de rango
- **WHEN** un cliente invoca `Mutation.submitReview` con `rating` menor a 1 o mayor a 5 o con comentario vacío
- **THEN** la mutación rechaza la solicitud con un error de validación y no encola mensaje alguno.

### Requirement: Capacidades Conversacionales y de Traducción con LLM
El API Gateway SHALL implementar `Query.translateMovie(movieId, targetLang)` para traducir sinopsis y reseñas preservando el título original de la película, y `Mutation.askCinephile(message, userId)` para responder consultas cinéfilas respaldadas por películas del catálogo en MongoDB. Si no hay clave de API configurada, ambos resolvers SHALL retornar un error controlado sin comprometer la estabilidad del servidor.

#### Scenario: Traducción preservando título original
- **WHEN** un cliente solicita `Query.translateMovie` con `targetLang: "es"` y la clave `GEMINI_API_KEY` está configurada
- **THEN** el sistema retorna el título original sin alterar junto con la sinopsis y reseñas traducidas al idioma solicitado.

#### Scenario: Respuesta controlada sin clave API de LLM
- **WHEN** se invoca `Query.translateMovie` o `Mutation.askCinephile` sin `GEMINI_API_KEY` configurada
- **THEN** el API Gateway retorna un error GraphQL descriptivo indicando que la funcionalidad LLM no está habilitada.
