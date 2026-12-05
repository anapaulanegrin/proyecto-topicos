# curation-agent Specification

## Purpose
Define el saneamiento inicial del catálogo de DCIC-Flix26 mediante el microservicio `curation-agent`: ciclo de vida, acceso a datos por MCP, reglas determinísticas, imputación de ratings con LLM, colecciones curadas, auditoría y notificación `catalog.cleaned`.

## Requirements

### Requirement: Aislamiento y Orquestación del Agente de Curación
El servicio `curation-agent` SHALL ejecutarse exclusivamente en `internal_net` sin puertos publicados, iniciar después de que `mongodb` y `rabbitmq` estén `healthy`, reiniciarse solo ante fallo (`restart: on-failure`) y terminar con código `0` al completar su trabajo.

#### Scenario: Ejecución como proceso que finaliza
- **WHEN** el stack se levanta con `docker compose up --build` y el agente completa la curación
- **THEN** el contenedor `curation-agent` termina con código `0` y no vuelve a reiniciarse.

### Requirement: Acceso a Datos mediante Servidor MCP Propio
El agente SHALL leer y escribir MongoDB únicamente a través de las herramientas de un servidor MCP interno (transporte stdio, proceso hijo), incluyendo `get_lifecycle`, `set_lifecycle`, `read_raw_batch`, `reset_clean_collections`, `write_clean_batch`, `write_audit_details` y `write_audit_summary`, con argumentos validados por Zod. La curación SHALL NOT depender de `graphql-api`.

#### Scenario: Argumentos inválidos en una herramienta
- **WHEN** se invoca una herramienta con una colección no permitida o un lote mayor a 1000 elementos
- **THEN** el servidor MCP rechaza la llamada sin modificar la base de datos.

#### Scenario: Protección de las colecciones crudas
- **WHEN** la curación se ejecuta de principio a fin
- **THEN** las colecciones `movies` y `reviews` conservan la misma cantidad de documentos y contenido que antes de iniciar.

### Requirement: Warm Start sin Reprocesamiento
El agente SHALL consultar `system_state {_id:"lifecycle"}` al iniciar y, si `curationCompleted` es `true`, finalizar con código `0` sin reejecutar reglas, sin modificar MongoDB y sin invocar al LLM. Si además `status` es `INDEXING`, SHALL republicar `catalog.cleaned` antes de finalizar; en otro estado SHALL NOT publicar mensajes.

#### Scenario: Segundo arranque con el sistema listo
- **WHEN** el agente inicia con `curationCompleted: true` y `status: "READY"`
- **THEN** registra en el log que se trata de un *warm start* y termina con código `0` sin publicar mensajes ni consumir tokens.

#### Scenario: Republicación del evento pendiente
- **WHEN** el agente inicia con `curationCompleted: true` y `status: "INDEXING"`
- **THEN** publica nuevamente `{ event: "CATALOG_CLEANED", timestamp }` como mensaje persistente confirmado en `catalog.cleaned` y termina con código `0` sin reejecutar reglas ni consumir tokens.

### Requirement: Cold Start y Recuperación tras Interrupción
Si el documento de ciclo de vida no existe o `curationCompleted` es `false`, el agente SHALL escribir `status: "CLEANING"`, eliminar `movies_clean`, `reviews_clean`, `audit_logs` y `audit_details`, y reconstruirlas desde las colecciones crudas.

#### Scenario: Primer arranque
- **WHEN** no existe el documento `lifecycle`
- **THEN** el agente pasa a `CLEANING` y genera las colecciones curadas y la auditoría.

#### Scenario: Recuperación tras una caída a mitad de proceso
- **WHEN** el agente inicia con `status: "CLEANING"` y `curationCompleted: false`
- **THEN** descarta los resultados parciales y rehace la curación completa, sin documentos duplicados.

### Requirement: Finalización y Notificación de Catálogo Limpio
Tras guardar las colecciones curadas y la auditoría, el agente SHALL establecer `status: "INDEXING"` y `curationCompleted: true`, publicar `{ event: "CATALOG_CLEANED", timestamp }` como mensaje persistente confirmado en la cola durable `catalog.cleaned` y terminar con código `0`. El agente SHALL NOT escribir el estado `READY`.

#### Scenario: Curación completada
- **WHEN** todas las escrituras finalizan correctamente
- **THEN** `system_state` queda en `INDEXING` con `curationCompleted: true` y la cola `catalog.cleaned` recibe el evento.

#### Scenario: Fallo antes de completar
- **WHEN** ocurre un error no recuperable antes de marcar `curationCompleted`
- **THEN** el agente termina con código distinto de `0` y no publica el evento.

### Requirement: Deduplicación de Películas (R1)
El agente SHALL considerar duplicadas dos películas solo si coinciden su título normalizado (trim, minúsculas, espacios colapsados, sin tildes), su año parseado y su `imdb.id`. Un documento sin `imdb.id` SHALL fusionarse únicamente si su grupo de título y año tiene un único `imdb.id` distinto; en otro caso SHALL quedar separado. De cada conjunto de duplicados SHALL conservar, con su `_id` original, el que tenga más campos no nulos (desempate: más `imdb.votes`, luego `_id` menor) y construir el mapa `oldId → canonicalId`.

#### Scenario: Duplicados con distinta completitud
- **WHEN** dos películas comparten título, año e `imdb.id` y una tiene más campos no nulos
- **THEN** solo esa queda en `movies_clean` y la otra se mapea a su `_id` y se audita como `MOVIE_DEDUP`.

#### Scenario: Homónimas con distinto imdb.id
- **WHEN** dos películas comparten título y año pero tienen `imdb.id` distintos
- **THEN** ambas quedan en `movies_clean`.

#### Scenario: Documento sin imdb.id con grupo inequívoco
- **WHEN** un documento sin `imdb.id` comparte título y año con películas que tienen un único `imdb.id` distinto
- **THEN** se fusiona con ellas.

#### Scenario: Documento sin imdb.id con grupo ambiguo
- **WHEN** un documento sin `imdb.id` comparte título y año con películas de dos o más `imdb.id` distintos, o solo con otras sin `imdb.id`
- **THEN** queda como película separada.

#### Scenario: Empate de completitud y votos
- **WHEN** dos duplicados empatan en campos no nulos y en `imdb.votes`
- **THEN** gana el de `_id` menor.

### Requirement: Normalización de Tipos de Películas (R2–R4)
El agente SHALL normalizar `year` (primer número de 4 dígitos entre 1870 y el año actual + 1, o `null`), `runtime` (entero en minutos positivo, o `null`), `genres` (array de strings sin espacios sobrantes ni repetidos, o `[]`), `imdb.rating` (número `0..10`, o `null`), `imdb.votes` (entero no negativo, o `null`) y `title` (trim y espacios colapsados).

#### Scenario: Año y duración corruptos
- **WHEN** una película tiene `year: "1981è"` y `runtime: "120 min"`
- **THEN** queda con `year: 1981` y `runtime: 120`.

#### Scenario: Duración en horas y minutos
- **WHEN** `runtime` es `"1h 25m"`
- **THEN** queda en `85`.

#### Scenario: Valores irrecuperables
- **WHEN** `runtime` es `-94` e `imdb.rating` es `""` o `70`
- **THEN** ambos quedan en `null`.

#### Scenario: Géneros delimitados
- **WHEN** `genres` es `"Action, Drama"` o contiene elementos con espacios o repetidos
- **THEN** queda como un array limpio sin repetidos, por ejemplo `["Action","Drama"]`.

### Requirement: Purga de Spam (R5)
El agente SHALL eliminar, antes de cualquier llamada al LLM, toda reseña cuyo comentario esté vacío o solo tenga espacios, o cuyo texto, tras trim y minúsculas, sea `...`, `n/a`, `???`, `1234`, `none`, `ok`, `no comment`, `idk`, `asdf`, `movie`, `asdfghjkl` o `test`.

#### Scenario: Comentarios basura
- **WHEN** el comentario es `""`, `"   "`, `"???"`, `"OK"`, `"1234"` o `"asdfghjkl"`
- **THEN** la reseña no llega a `reviews_clean`, no se envía al LLM y se audita como `SPAM_REVIEW`.

#### Scenario: Opiniones cortas legítimas
- **WHEN** el comentario es `"10/10"`, `"good"` o `"nice"`
- **THEN** la reseña no se considera spam.

### Requirement: Normalización de Fechas (R6)
El agente SHALL convertir `reviews.date` y `movies.lastupdated` a `Date` a partir de formatos reconocidos explícitamente (ISO, epoch en milisegundos, `n/n/yyyy`), interpretando `n/n/yyyy` ambiguo como `dd/mm`, y SHALL asignar `null` a lo no parseable. Las fechas ambiguas y no parseables de reseñas SHALL quedar en `audit_details`.

#### Scenario: Fecha con día mayor a 12
- **WHEN** la fecha es `"16/08/2026"`
- **THEN** se interpreta como 16 de agosto de 2026.

#### Scenario: Fecha en formato mm/dd
- **WHEN** la fecha es `"08/16/2026"`
- **THEN** se interpreta como 16 de agosto de 2026.

#### Scenario: Fecha ambigua
- **WHEN** la fecha es `"01/09/2024"`
- **THEN** se interpreta como 1 de septiembre de 2024 y se audita como ambigua.

#### Scenario: Fecha no parseable
- **WHEN** la fecha es `"yesterday"` o `"circa 2023"`
- **THEN** queda en `null` y se audita con categoría `DATE`.

### Requirement: Integridad Referencial y Votos Únicos (R7–R8)
El agente SHALL remapear `movie_id` con el mapa de R1, eliminar las reseñas cuya película no exista en `movies_clean` y, para cada `(user_id, movie_id)` con `user_id` no vacío, conservar únicamente la reseña de fecha más reciente (desempate: `_id` mayor).

#### Scenario: Reseña de un duplicado descartado
- **WHEN** una reseña apunta a una película descartada por R1
- **THEN** queda en `reviews_clean` apuntando al `_id` canónico.

#### Scenario: Reseña huérfana
- **WHEN** el `movie_id` no existe ni se puede remapear
- **THEN** la reseña se elimina y se audita como `ORPHAN_REVIEW`.

#### Scenario: Votos repetidos
- **WHEN** un usuario tiene dos reseñas válidas sobre la misma película
- **THEN** queda la más reciente y la otra se audita como `DUPLICATE_VOTE`.

#### Scenario: Reseñas anónimas
- **WHEN** varias reseñas con `user_id` vacío apuntan a la misma película
- **THEN** todas se conservan.

### Requirement: Anonimización de Usuarios
El agente SHALL convertir `user_id: "usr_0000"` en `user_id: ""` antes de R8, auditar cada conversión como `USER_ANONYMIZED` y conservar las reseñas anónimas en `reviews_clean`, contando para `communityStats`. R8 SHALL NOT deduplicar reseñas anónimas entre sí.

#### Scenario: Conversión de usr_0000
- **WHEN** una reseña sobreviviente a R5 y R7 tiene `user_id: "usr_0000"`
- **THEN** queda con `user_id: ""` y se registra en `audit_details` con categoría `USER_ANONYMIZED`.

#### Scenario: Varias anónimas sobre la misma película
- **WHEN** dos o más reseñas anónimas apuntan a la misma película
- **THEN** todas se insertan en `reviews_clean` sin violar el índice único.

#### Scenario: Selector de usuarios
- **WHEN** el estado es `READY` y se consulta `Query.users`
- **THEN** no aparece ningún usuario anónimo.

### Requirement: Imputación de Ratings con LLM y Guardrail
El agente SHALL conservar ratings enteros `1..5`, convertir sin LLM los strings `"1".."5"` e imputar con Gemini los ratings nulos, fuera de rango o no numéricos de las reseñas sobrevivientes a R5, R7 y R8, en lotes secuenciales de 25 usando `generateObject` con esquema Zod. SHALL descartar resultados con `reviewId` ajeno al lote o rating fuera de `1..5`, y reintentar un lote fallido hasta 3 veces con backoff exponencial.

#### Scenario: Conversión sin LLM
- **WHEN** el rating es `"4"`
- **THEN** queda como `4`, se audita como `RATING_CAST` y no se envía al LLM.

#### Scenario: Imputación exitosa
- **WHEN** una reseña válida tiene rating `null` o `999` y Gemini devuelve un rating válido
- **THEN** se guarda en `reviews_clean` con `source: "LLM_IMPUTED"` y se audita como `RATING_LLM` con la justificación.

#### Scenario: Resultado inventado por el modelo
- **WHEN** la respuesta incluye un `reviewId` que no estaba en el lote
- **THEN** ese resultado se descarta sin afectar ninguna reseña.

#### Scenario: Lote que sigue fallando
- **WHEN** un lote no obtiene ratings válidos tras 3 reintentos
- **THEN** sus reseñas pendientes quedan fuera de `reviews_clean`, se auditan como `RATING_UNRESOLVED` y la curación continúa.

### Requirement: Degradación sin Clave de LLM
Sin `GEMINI_API_KEY`, el agente SHALL completar todas las reglas, excluir de `reviews_clean` las reseñas sin rating válido, auditar su cantidad y motivo, alcanzar `INDEXING` y publicar `catalog.cleaned`.

#### Scenario: Curación sin clave
- **WHEN** el agente se ejecuta en cold start con `GEMINI_API_KEY` vacía
- **THEN** termina con código `0`, `ratingsImputedByLlm` es `0`, las reseñas afectadas figuran como `RATING_UNRESOLVED` con motivo `NO_API_KEY` y siguen presentes en `reviews`.

#### Scenario: Aviso al finalizar
- **WHEN** finaliza una curación en la que `N` reseñas quedaron sin rating por falta de clave
- **THEN** el agente loguea `N reseñas sin rating por falta de GEMINI_API_KEY; para imputarlas: docker compose down -v`.

### Requirement: Colecciones Curadas Compatibles
El agente SHALL generar `movies_clean` (con `communityStats { avgRating, reviewCount }` derivado de `reviews_clean`; índices `title`, `year`, `genres`) y `reviews_clean` (`movie_id` canónico, `rating` entero `1..5`, `date` `Date|null`, `user_email` conservado, `source` `SEED` o `LLM_IMPUTED`; índices `movie_id`, `user_id` y único parcial `(user_id, movie_id)` con `partialFilterExpression { user_id: { $type: "string", $gt: "" } }`), insertando en lotes de 1000.

#### Scenario: Compatibilidad con el worker de ingesta
- **WHEN** `ingestion-worker` procesa un voto de un usuario que ya tiene reseña curada sobre esa película
- **THEN** actualiza ese documento sin crear otro y recalcula `communityStats` en `movies_clean`.

#### Scenario: Película sin reseñas
- **WHEN** una película curada no tiene reseñas
- **THEN** su `communityStats` es `{ avgRating: null, reviewCount: 0 }`.

### Requirement: Auditoría de la Curación
El agente SHALL escribir `audit_logs {_id:"summary"}` con conteos iniciales y finales, un objeto `metrics` con exactamente las 11 claves que consume `graphql-api`, datos adicionales fuera de `metrics` y `completedAt`; y un documento en `audit_details` por cada corrección o descarte, con `entityType`, `entityId`, `category`, `before`, `after`, `justification` y `createdAt`. `category` SHALL pertenecer a la lista `MOVIE_DEDUP`, `YEAR_RUNTIME`, `GENRES`, `IMDB_TITLE`, `SPAM_REVIEW`, `DATE`, `ORPHAN_REVIEW`, `USER_ANONYMIZED`, `DUPLICATE_VOTE`, `RATING_CAST`, `RATING_LLM`, `RATING_UNRESOLVED`. `audit_details` SHALL NOT contener `user_email`.

#### Scenario: Resumen consumible por GraphQL
- **WHEN** la curación termina y se consulta `Query.auditSummary`
- **THEN** devuelve conteos y métricas distintos de cero y `completedAt` con fecha.

#### Scenario: Consistencia de conteos
- **WHEN** se compara el resumen con las colecciones
- **THEN** `moviesFinal` y `reviewsFinal` coinciden con los documentos de `movies_clean` y `reviews_clean`, y las diferencias con los iniciales se explican por R1 y por R5, R7, R8 y los ratings no resueltos.

#### Scenario: Filtrado del detalle por categoría
- **WHEN** se consulta `Query.auditDetails(category: "SPAM_REVIEW")`
- **THEN** devuelve únicamente descartes por spam, sin correos electrónicos.
