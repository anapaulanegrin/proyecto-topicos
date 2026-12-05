## Context

Tras las Fases 1 y 2, `mongodb` contiene las colecciones crudas `movies` (19.842) y `reviews` (61.488), `graphql-api` ya lee en forma dual según `system_state` y expone `auditSummary`/`auditDetails`, e `ingestion-worker` escribe en `reviews_clean` y `movies_clean`. La Fase 3 construye `services/curation-agent`, que produce esas colecciones sin modificar ninguno de los dos servicios existentes. Ver `proposal.md` para la motivación y `specs/curation-agent/spec.md` para los contratos normativos.

## Goals / Non-Goals

**Goals:**
- Sanear el dataset con reglas determinísticas reproducibles y usar Gemini únicamente para imputar ratings.
- Acceder a MongoDB exclusivamente mediante un servidor MCP propio.
- Ser idempotente y recuperable: una interrupción antes de completar se resuelve rehaciendo todo; una posterior, republicando el evento.
- Completar la curación aun sin `GEMINI_API_KEY`.

**Non-Goals:**
- Escribir el estado `READY` o consumir `catalog.cleaned` (Fase 4, `recommender`).
- Modificar `services/graphql-api` o `services/ingestion-worker`.
- Frontend de `/audit` (Fase 5).
- Re-curación incremental o re-imputación posterior de reseñas sin rating.

## Decisions

### 1. Servicio, stack y estructura
- **Decisión:** `services/curation-agent` en Node.js 20 (`node:20-alpine`), ESM (`"type": "module"`). Dependencias: `@modelcontextprotocol/sdk` `^1`, `mongodb` `^6` (misma línea de driver que usa Mongoose 8 en los otros servicios), `amqplib` `^0.10.5`, `ai` `^4.3.16`, `@ai-sdk/google` `^1.2.15`, `zod` `^3.25`.
- `zod` se fija en `^3.25` y no en `^3.24.2` porque `@modelcontextprotocol/sdk` actual declara `zod ^3.25 || ^4.0` como peer dependency. Sigue siendo la línea 3 de `graphql-api`.
- **Estructura `src/`:**
  - `index.js`: orquestación del ciclo de vida y del pipeline, códigos de salida.
  - `config.js`: variables de entorno.
  - `mcp/server.js`: proceso hijo; único módulo que importa `mongodb`.
  - `mcp/client.js`: lanza el servidor por stdio y expone llamadas tipadas a las herramientas.
  - `rules/normalize.js`: funciones puras de R2, R3, R4 y parseo de fechas (R6).
  - `rules/movies.js`: normalización de películas y R1.
  - `rules/reviews.js`: R5, R6, R7, R8 y conversión de ratings string.
  - `llm.js`: imputación por lotes, guardrail, reintentos.
  - `audit.js`: categorías, métricas y registro del detalle.
  - `pipeline.js`: reglas e imputación en memoria y armado del resumen, sin acceso a datos.
  - `rabbitmq.js`: publicación de `catalog.cleaned`.
- **Pruebas:** `test/*.test.js` con el runner nativo `node:test` (sin dependencias nuevas).

### 2. Servidor MCP interno (stdio)
- **Decisión:** `index.js` lanza `src/mcp/server.js` con `StdioClientTransport`. El transporte solo hereda un subconjunto seguro del entorno, por lo que `MONGO_URI` se pasa explícitamente en `env`; `GEMINI_API_KEY` no se pasa al servidor. El servidor escribe logs únicamente en `stderr` (heredado por el agente), porque `stdout` es el canal del protocolo.
- El pipeline es código determinístico que invoca las herramientas en un orden fijo; el LLM no decide qué herramienta usar.
- **Herramientas (lista cerrada, argumentos validados con Zod):**

| Tool | Argumentos | Efecto |
| :--- | :--- | :--- |
| `get_lifecycle` | `{}` | Devuelve `system_state {_id:"lifecycle"}` o `null`. |
| `set_lifecycle` | `status: "CLEANING"\|"INDEXING"`, `curationCompleted: boolean` | Upsert con `updatedAt`. No admite `READY`. |
| `read_raw_batch` | `collection: "movies"\|"reviews"`, `skip: int >= 0`, `limit: int 1..1000` | Devuelve `{docs, total}` ordenado por `_id`. |
| `reset_clean_collections` | `{}` | Elimina `movies_clean`, `reviews_clean`, `audit_logs`, `audit_details` y recrea sus índices. |
| `write_clean_batch` | `collection: "movies_clean"\|"reviews_clean"`, `docs: array 1..1000` | `insertMany`. Valida cada documento con el esquema Zod de la colección. |
| `write_audit_details` | `entries: array 1..1000` | `insertMany` en `audit_details`; el servidor agrega `createdAt`. |
| `write_audit_summary` | `summary: object` | `replaceOne` con upsert de `audit_logs {_id:"summary"}`; el servidor agrega `completedAt`. |

- **Serialización:** `ObjectId` y `Date` viajan como Extended JSON canónico (`BSON.EJSON`, exportado por `mongodb`); el servidor deserializa antes de validar y escribir. Ninguna herramienta acepta nombres de colección fuera de los enumerados, por lo que las crudas no son escribibles.
- **Alternativas consideradas:** MCP sobre `graphql-api` (descartado: acopla la curación al gateway y lo obliga a exponer escritura masiva) y MCP por HTTP en un contenedor aparte (descartado: un servicio y un puerto más sin beneficio).

### 3. Ciclo de vida
1. Conectar a MongoDB con reintentos (15 intentos, 2 s). El healthcheck puede dar `healthy` mientras la imagen oficial todavía importa el dataset escuchando solo en `localhost`; los reintentos cubren esa ventana.
2. `get_lifecycle`. Si `curationCompleted === true`, es *warm start*: no se ejecutan reglas, no se escribe en MongoDB ni se llama a Gemini.
   - `status === "INDEXING"`: el evento pudo no haberse publicado o procesado. Se republica `catalog.cleaned` (igual que en el paso 8) y se sale con `0`. Si la publicación falla, se sale con `1` y `restart: on-failure` reintenta.
   - Cualquier otro estado (normalmente `READY`): se loguea y se sale con `0` sin conectar a RabbitMQ.
3. Si `movies` o `reviews` están vacías: salir con código `1` (no se marca nada).
4. `set_lifecycle(CLEANING, false)` y luego `reset_clean_collections`.
5. Leer crudas en lotes de 1000; ejecutar reglas en memoria; imputar ratings.
6. Escribir `reviews_clean`, `movies_clean` (con `communityStats`), `audit_details` y por último `audit_logs`, en lotes de 1000.
7. Conectar a RabbitMQ y asegurar la cola durable `catalog.cleaned` **antes** de marcar la curación como completa.
8. `set_lifecycle(INDEXING, true)`; publicar `{ "event": "CATALOG_CLEANED", "timestamp": ISO }` con `persistent: true` sobre un *confirm channel* (`waitForConfirms`), con reintentos; salir con `0`.
- Cualquier error no recuperable sale con código `1`; `restart: on-failure` reinicia y, si `curationCompleted` sigue en `false`, se rehace todo.
- Al terminar una curación en la que quedaron reseñas sin rating por `NO_API_KEY`, el agente loguea: `N reseñas sin rating por falta de GEMINI_API_KEY; para imputarlas: docker compose down -v`. Esta limitación se documenta además en el `README.md`.
- El documento `lifecycle` guarda `status`, `curationCompleted`, `updatedAt`.

### 4. Orden del pipeline
`normalización R2–R4 de todas las películas crudas` → `R1` → sobre reseñas: `R5` → `R6` → `R7` → `anonimización de usr_0000` → `R8` → `conversión de ratings string` → `imputación Gemini` → `communityStats` → escritura.

R2 se aplica antes de R1 porque la clave de deduplicación usa el año ya parseado. Los contadores y el detalle de R2–R4 se calculan sobre las 19.842 películas crudas, incluidas las que luego R1 descarta.

### 5. Reglas determinísticas

**R1 — Deduplicación.** Dos películas son duplicadas solo si coinciden la clave de título + año **y** el `imdb.id`.
1. Clave: título normalizado (trim, minúsculas, espacios colapsados, sin tildes vía NFD y eliminación de marcas diacríticas) + año parseado por R2.
2. Dentro de cada clave se subagrupa por `imdb.id` (entero positivo, aceptado como número o string numérico; cualquier otra cosa cuenta como ausente).
3. Un documento sin `imdb.id` se suma al subgrupo existente solo si la clave tiene **un único** `imdb.id` distinto. Si tiene varios, o ninguno, ese documento queda separado (no se fusiona con nada).
4. En cada subgrupo gana el documento con más campos de primer nivel no nulos (se excluye `_id`; no cuentan `null`, `undefined`, `""`, `[]`, `{}`), evaluado sobre el documento ya normalizado; empate: mayor `imdb.votes` (`null` es el menor); empate: `_id` menor (orden hexadecimal).

Se construye `oldId → canonicalId`; el ganador conserva su `_id`. Exigir `imdb.id` evita fusionar películas distintas homónimas del mismo año: el dataset tiene 25 claves así (p. ej. *Black Sheep*, 2006, de directores distintos). Hoy todas las películas crudas traen `imdb.id`; la regla del punto 3 es defensiva.

**R2 — Año y duración.**
- `year`: primera secuencia de exactamente 4 dígitos dentro de `1870..añoActual+1` en la representación textual del valor (`"1981è"` → 1981, `-1994` → 1994, `"2006–2012"` → 2006); si no hay, `null`.
- `runtime`: número → entero truncado. Texto: formato `"<h>h <m>m"` → `h*60+m` (76 películas del dataset usan ese formato; tomar solo el primer entero convertiría `"1h 25m"` en 1); en otro caso, primer entero con signo (`"120 min"` → 120). Resultado `<= 0` o no parseable → `null`.

**R3 — Géneros.** String → `split` por `,`, `/` o `|`; array → cada elemento string se divide igual. `trim`, se descartan vacíos y repetidos preservando el orden. Ausente o inválido → `[]`.

**R4 — IMDb y título.**
- `imdb.rating`: número o string numérico en `0..10`; si no, `null` (el dataset trae `-1`, `14.5` y valores 40–84).
- `imdb.votes`: entero no negativo; los strings con separador de miles (`"1,234"`) se convierten; `""` o inválido → `null`. Necesario para el desempate de R1, el orden del catálogo y el recomendador.
- `title`: `trim` y espacios colapsados.

**R5 — Spam** (antes de cualquier llamada a Gemini). Comentario normalizado = trim y minúsculas. Se elimina la reseña si está vacío (o solo espacios) o si es igual a uno de los textos marcados como spam en la tabla.

El criterio sale de los datos: el spam inyectado son textos cortos idénticos repetidos unas 80–200 veces. Se listaron los 453 comentarios exactos que aparecen **más de 50 veces** en el dataset crudo (1.669 textos distintos en total) y se marcó como spam cada uno que no expresa una opinión. 438 de ellos son reseñas redactadas (66 caracteres o más, 39.733 documentos) y se conservan. Los 15 restantes son:

| Comentario | Apariciones | ¿Spam? | Criterio |
| :--- | ---: | :---: | :--- |
| *(vacío o solo espacios)* | 196 | Sí | Sin contenido. |
| `...` | 155 | Sí | Solo signos. |
| `n/a` | 152 | Sí | Placeholder. |
| `???` | 97 | Sí | Solo signos. |
| `1234` | 97 | Sí | Tecleo de relleno. |
| `none` | 96 | Sí | Placeholder. |
| `ok` | 94 | Sí | Relleno sin juicio sobre la película. |
| `no comment` | 94 | Sí | Declara que no opina. |
| `idk` | 89 | Sí | Declara que no sabe. |
| `asdf` | 86 | Sí | Tecleo basura. |
| `nice` | 86 | **No** | Expresa una opinión positiva. |
| `good` | 86 | **No** | Expresa una opinión positiva. |
| `movie` | 85 | Sí | Palabra suelta sin opinión. |
| `asdfghjkl` | 85 | Sí | Tecleo basura. |
| `test` | 78 | Sí | Placeholder de prueba. |

- La lista es cerrada y fija en el código: decidir si un texto es una opinión es un juicio humano, no un umbral en ejecución.
- Total que elimina R5: **1.404** reseñas (1.208 por la lista y 196 vacías).
- `scripts/explore_dataset.py` informa 771 en su exploración inicial: cuenta vacío, `ok`, `...`, `none`, `test`, `n/a` (más `len < 3`, que no agrega casos) y no incluye `???`, `1234`, `no comment`, `idk`, `asdf`, `movie` ni `asdfghjkl` (633 reseñas). `771 + 633 = 1404`.

**R6 — Fechas** (`reviews.date` y `movies.lastupdated`). Solo se aceptan formatos reconocidos explícitamente; nunca se delega un string libre a `new Date()` (interpretaría `"circa 2023"` como una fecha válida).
- `Date` → se conserva.
- Número entero de 13 dígitos → epoch en milisegundos (177 reseñas).
- ISO `yyyy-mm-dd[ T]hh:mm:ss[.fracción]` o `yyyy-mm-dd` → UTC.
- `n/n/yyyy`: primer número > 12 → `dd/mm`; segundo > 12 → `mm/dd`; ambos ≤ 12 → `dd/mm` y se audita como ambiguo; ambos > 12 o fecha inexistente en el calendario → `null`.
- Cualquier otro valor (`"yesterday"`, `"circa 2023"`) → `null`, auditado.
- `movies.lastupdated` (las 19.842 son string) se convierte sin registrar detalle ni sumar a `datesNormalized`: es un cambio de formato uniforme que ocultaría las anomalías reales. Se cuenta en `extra.movieLastUpdatedConverted`.

**R7 — Huérfanas.** `movie_id` se remapea con el mapa de R1; si el resultado no está en `movies_clean`, se elimina la reseña.

**Anonimización** (entre R7 y R8). `user_id === "usr_0000"` (nombre `"Anonymous"`, fuera del rango `usr_0001`..`usr_2000`) pasa a `user_id: ""`, igual que las reseñas que ya vienen vacías. Cada conversión se audita como `USER_ANONYMIZED` y se cuenta en `extra.usersAnonymized`. `user_name` se conserva y las colecciones crudas no cambian.

**R8 — Votos repetidos.** Grupo `(user_id, movie_id remapeado)`. Gana la fecha más reciente (`null` es la más antigua); empate: `_id` mayor. Todas las candidatas ya tienen comentario válido por R5. Las reseñas anónimas (`user_id` vacío, de origen o por la anonimización) **no participan**: corresponden a personas distintas e indistinguibles. Se conservan en `reviews_clean`, se ven como reseñas y cuentan en `communityStats`.

### 6. Ratings
- Entero `1..5` → se conserva. String `"1".."5"` → entero, auditado como `RATING_CAST`.
- `null`, fuera de `1..5` (`-1`, `0`, `6`, `10`, `100`, `999`) o no numérico → imputación.

### 7. Imputación con Gemini
- Modelo `GEMINI_MODEL` (default `gemini-3.5-flash-lite`). Lotes de 25, secuenciales. Cada ítem: `{reviewId, comment, movieTitle, genres}`. Nunca se envían `user_id`, `user_name` ni `user_email`.
- `generateObject` con Zod `{ results: [{ reviewId: string, rating: int 1..5, justification: string }] }`, `maxRetries: 0` (la política de reintentos es propia) y `abortSignal` de 60 s. La justificación se recorta a 300 caracteres.
- **Guardrail:** se descarta todo resultado con `reviewId` ajeno al lote o rating fuera de rango; ante `reviewId` repetido vale el primero. Una respuesta que no cumple el esquema cuenta como lote fallido.
- **Reintentos:** por lote, 1 intento + hasta 3 reintentos con espera de 4 s, 8 s y 16 s; cada reintento envía solo las reseñas aún sin rating válido.
- **Cortacircuito:** un error de autenticación, permiso o modelo inexistente, o 3 lotes consecutivos sin ningún resultado tras agotar reintentos, detiene las llamadas; las pendientes quedan sin resolver. Evita que una clave inválida o una cuota agotada bloqueen la curación durante decenas de minutos.
- **Sin `GEMINI_API_KEY`:** no se llama al SDK.
- Las reseñas sin rating válido quedan fuera de `reviews_clean` (siguen en `reviews`) y se auditan como `RATING_UNRESOLVED` con uno de estos motivos: `NO_API_KEY`, `LLM_CONFIG_ERROR`, `LLM_BATCH_FAILED`, `LLM_NO_VALID_RESULT`, `LLM_CIRCUIT_OPEN`.

### 8. Esquemas de salida

**`movies_clean`:** todos los campos de `movies`, con `_id` original del ganador; `title` normalizado; `year` y `runtime` `int|null`; `genres: string[]`; `imdb.rating` `number|null`; `imdb.votes` `int|null`; `lastupdated` `Date|null`; `communityStats: { avgRating, reviewCount }` calculado a partir del conjunto final de `reviews_clean` con la misma forma que `processor.js` (`avgRating = Number(promedio.toFixed(2))`). Sin reseñas: `{ avgRating: null, reviewCount: 0 }`. Índices: `title`, `year`, `genres`.

**`reviews_clean`:** `_id` original, `movie_id` (`ObjectId` canónico), `user_id`, `user_name`, `user_email`, `rating` (`int 1..5`), `comment` (trim), `date` (`Date|null`), `source`: `"SEED"`, o `"LLM_IMPUTED"` si el rating fue imputado (valores definidos en `docs/architecture.md`). `user_email` se conserva en BD; `graphql-api` ya lo excluye por proyección.
- Índices: `{movie_id:1}`, `{user_id:1}` y **único** `{user_id:1, movie_id:1}` (clave del upsert del worker) con `partialFilterExpression: { user_id: { $type: "string", $gt: "" } }`, porque las reseñas anónimas pueden repetir película. El worker siempre escribe `user_id` no vacío, así que la unicidad lo cubre por completo.

**`audit_logs` `{_id:"summary"}`:** `moviesInitial`, `moviesFinal`, `reviewsInitial`, `reviewsFinal`, `metrics`, `extra`, `completedAt`.

`metrics` usa exactamente las 11 claves de `EMPTY_AUDIT_METRICS`:

| Clave | Cuenta |
| :--- | :--- |
| `moviesDeduplicated` | Documentos descartados por R1 (no grupos). |
| `yearsNormalized` | Películas crudas cuyo `year` cambió de valor o tipo. `null`/ausente que sigue `null` no cuenta. |
| `runtimesFixed` | Ídem para `runtime`. |
| `genresNormalized` | Películas cuyo `genres` cambió (string, elementos con espacios, delimitados o repetidos). Ausente → `[]` no cuenta. |
| `imdbRatingsFixed` | Películas cuyo `imdb.rating` cambió de valor o tipo. |
| `titlesTrimmed` | Películas cuyo `title` cambió. |
| `spamReviewsPurged` | Reseñas eliminadas por R5. |
| `datesNormalized` | Reseñas sobrevivientes a R5 cuya `date` no era `Date` (convertidas o llevadas a `null`). |
| `orphanReviewsRemoved` | Reseñas eliminadas por R7. |
| `duplicateVotesResolved` | Reseñas eliminadas por R8. |
| `ratingsImputedByLlm` | Reseñas con rating imputado y aceptado. |

**Diferencias con la exploración inicial de `scripts/explore_dataset.py`.** La sección inicial del script solo detecta valores de tipo texto; las métricas cuentan toda corrección. La sección "Conteos esperados post-reglas" del mismo script coincide con `audit_logs`.

| Métrica | Exploración inicial | Casos extra que cuenta la métrica | Total |
| :--- | ---: | :--- | ---: |
| `genresNormalized` | 378 (`genres` como string) | 241 arrays con elementos rodeados de espacios (`[" Biography ", " Drama "]`). No hay arrays con delimitadores, repetidos ni vacíos. Los 43 sin `genres` quedan en `[]` y no cuentan. | 619 |
| `imdbRatingsFixed` | 153 (`imdb.rating` string: 135 numéricos en rango y 18 vacíos) | 250 numéricos fuera de `0..10`, que quedan en `null`: 57 valen `-1`, 61 valen `14.5` y 132 están entre 40 y 84. | 403 |
| `datesNormalized` | 733 (`date` string) | 177 enteros de 13 dígitos (epoch en milisegundos). Ninguna reseña con fecha anómala es spam, así que R5 no resta. | 910 |

Composición de las 910 fechas:

| Formato crudo | Ejemplo | Cantidad | Resultado |
| :--- | :--- | ---: | :--- |
| `dd/mm/yyyy` | `06/04/2024` | 179 | `Date` (74 ambiguas, leídas como `dd/mm`) |
| epoch en milisegundos | `1707057516000` | 177 | `Date` |
| `yyyy-mm-dd` | `2026-02-18` | 173 | `Date` |
| texto `yesterday` | `yesterday` | 197 | `null` |
| texto `circa 2023` | `circa 2023` | 184 | `null` |

Las 381 que quedan en `null` (`extra.datesUnparseable`) son solo esos dos textos. `yesterday` es relativo y el dataset no da fecha de referencia; `circa 2023` solo da un año aproximado. Convertirlas obligaría a inventar día y mes, y alteraría qué voto gana en R8. El valor original queda en `audit_details` (categoría `DATE`).

`extra` (fuera de `metrics`): `imdbVotesNormalized`, `movieLastUpdatedConverted`, `reviewsRemapped`, `datesAmbiguous`, `datesUnparseable`, `anonymousReviews`, `usersAnonymized`, `ratingsCastFromString`, `ratingsUnresolved`, `ratingsUnresolvedByReason`, `llm: { enabled, model, batches, failedBatches }`.

Invariantes: `moviesFinal = moviesInitial − moviesDeduplicated`; `reviewsFinal = reviewsInitial − spamReviewsPurged − orphanReviewsRemoved − duplicateVotesResolved − extra.ratingsUnresolved`.

**`audit_details`:** `{ entityType: "MOVIE"|"REVIEW", entityId: string, category, before, after, justification, createdAt }`. Índice: `category`. `before`/`after` contienen solo los campos afectados y **nunca** `user_email` (el detalle se expone por GraphQL). En eliminaciones `after` es `null`.

Lista cerrada de `category` (por la que filtra `/audit`):

| Category | Origen | entityType | `before` → `after` |
| :--- | :--- | :--- | :--- |
| `MOVIE_DEDUP` | R1 | MOVIE (descartada) | `{_id,title,year,imdbId}` → `{canonicalId}` |
| `YEAR_RUNTIME` | R2 | MOVIE | campo `year` y/o `runtime` modificado |
| `GENRES` | R3 | MOVIE | `{genres}` |
| `IMDB_TITLE` | R4 | MOVIE | `title`, `imdbRating` y/o `imdbVotes` modificados |
| `SPAM_REVIEW` | R5 | REVIEW | `{comment,rating}` → `null` |
| `DATE` | R6 | REVIEW | `{date}`; la justificación indica conversión, ambigüedad o no parseable. Las fechas `n/n/yyyy` ambiguas se registran siempre |
| `ORPHAN_REVIEW` | R7 | REVIEW | `{movie_id}` → `null` |
| `USER_ANONYMIZED` | Anonimización | REVIEW | `{user_id:"usr_0000"}` → `{user_id:""}` |
| `DUPLICATE_VOTE` | R8 | REVIEW (descartada) | `{user_id,movie_id,date}` → `{keptReviewId}` |
| `RATING_CAST` | Ratings | REVIEW | `{rating:"4"}` → `{rating:4}` |
| `RATING_LLM` | Gemini | REVIEW | `{rating}` → `{rating}`; justificación de Gemini |
| `RATING_UNRESOLVED` | Gemini | REVIEW | `{rating,comment}` → `null`; justificación `<motivo>: <descripción>` |

El remapeo de `movie_id` sin eliminación no genera detalle (queda en `extra.reviewsRemapped`; el origen se ve en `MOVIE_DEDUP`).

`graphql-api` solo expone las 11 métricas: lo guardado en `extra` no llega a GraphQL. En `/audit`, los totales de ratings convertidos y no resueltos y sus motivos se obtienen con `auditDetails(category: "RATING_CAST" | "RATING_UNRESOLVED")`.

### 9. Docker Compose
- `curation-agent`: `build: ./services/curation-agent`, solo `internal_net`, sin `ports`, `depends_on` `mongodb` y `rabbitmq` con `condition: service_healthy`, `restart: on-failure`.
- Variables: `MONGO_URI`, `RABBITMQ_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL` (`${GEMINI_MODEL:-gemini-3.5-flash-lite}`, igual que `graphql-api`).
- Sin `healthcheck`: es un proceso que termina.
- `rabbitmq` recibe `hostname: rabbitmq`: el nombre del nodo deriva del hostname y sin uno fijo cada contenedor recreado estrena un directorio de datos, perdiendo las colas durables guardadas en el volumen.

## Requisitos para la Fase 4 (`recommender`)

- El `recommender` SHALL excluir del entrenamiento SVD, y de las recomendaciones por usuario, todas las reseñas de `reviews_clean` con `user_id` vacío: agrupadas, simularían un usuario inexistente con cientos de votos de personas distintas.

## Risks / Trade-offs

- **[Trade-off] Anónimas en el selector antes de `READY`:** `Query.users` filtra `user_id` vacío, pero hasta `READY` lee la colección cruda `reviews`, donde `usr_0000` sigue presente. Desaparece al pasar a `reviews_clean`.
- **[Trade-off] R5 por lista cerrada:** un texto basura que no esté en la tabla llegaría a `reviews_clean`. La tabla cubre todos los textos repetidos del dataset entregado.
- **[Riesgo] Caída entre `curationCompleted: true` y la confirmación de la publicación:** → **Mitigación:** el reinicio encuentra `INDEXING` y republica.
- **[Trade-off] `catalog.cleaned` puede entregarse más de una vez:** cada arranque en `INDEXING` publica otro mensaje, y mientras no exista el `recommender` se acumulan en la cola. El consumidor debe tolerar duplicados.
- **[Riesgo] Cuota o límite de tasa de Gemini** (~2.100 reseñas, ~86 llamadas). → Backoff y cortacircuito; la curación termina aunque queden reseñas sin resolver.
- **[Trade-off] Sin reanudación parcial:** una caída durante la imputación repite las llamadas ya hechas. Se prefiere la simplicidad de rehacer todo.
- **[Trade-off] Una curación sin clave o incompleta queda como definitiva:** para imputar después hay que reinicializar (`docker compose down -v`). El agente lo avisa en el log y queda documentado en el `README.md`.
- **[Trade-off] El estado queda en `INDEXING`** hasta la Fase 4; `graphql-api` sigue sirviendo las colecciones crudas y bloquea `submitReview`.
- **[Riesgo] Memoria:** el agente procesa ~81.000 documentos en RAM; es holgado para este volumen.
