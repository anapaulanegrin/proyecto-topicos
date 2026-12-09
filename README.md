# DCIC-Flix26

Proyecto final de **Tópicos Avanzados de Desarrollo Web (2026)** — DCIC, Universidad Nacional del Sur.

Alumnos: Juan Francisco Mitzig, Ana Paula Negrin.

La plataforma implementa un catálogo cinematográfico sobre una arquitectura de microservicios orquestada con Docker Compose (MongoDB, RabbitMQ, API Gateway GraphQL, worker de ingesta asincrónica, agente de curación con MCP y Gemini, motor de recomendaciones en Python/FastAPI y frontend en React + Tailwind + Apollo Client). Todo el desarrollo se organizó de forma incremental y transversal a los distintos componentes usando **OpenSpec** (especificaciones y cambios por fase en `openspec/`).

---

## Cómo ejecutar el proyecto

### Requisitos previos
1. Tener **Docker Desktop abierto** y corriendo.
2. **Pegar el archivo `.env` en la raíz del repositorio** (al mismo nivel que `docker-compose.yml`). Se puede tomar `.env.example` como referencia y completar `GEMINI_API_KEY` para habilitar la imputación semántica y las funciones de IA en la interfaz.

### Arranque
Desde la raíz del repositorio, ejecutar un único comando:

```bash
docker compose up --build
```

No hace falta correr migraciones, scripts ni configuraciones manuales: MongoDB importa automáticamente `dataset/`, el agente de curación sanea el catálogo y notifica por RabbitMQ, y el motor de recomendaciones construye sus índices antes de habilitar el sistema.

- **Frontend:** http://localhost:3000
- **Auditoría oculta:** http://localhost:3000/audit
- **GraphQL API:** http://localhost:4000/graphql
- **RabbitMQ Management:** http://localhost:15672 (usuario y clave por defecto: `guest` / `guest`)

### Cold start vs. Warm start
- **Primer arranque (*cold start*):** MongoDB carga las colecciones crudas (`movies` y `reviews`), `curation-agent` las limpia hacia `movies_clean` y `reviews_clean` (`status: CLEANING`), luego `recommender` precomputa las recomendaciones (`status: INDEXING`) y recién al persistirlas pasa el sistema a `READY`. Mientras tanto, el frontend muestra el progreso en un banner y permite navegar el catálogo, ver sinopsis y leer reseñas previas, pero mantiene bloqueadas las recomendaciones y el envío de nuevos votos.
- **Arranques siguientes (*warm start*):** con los volúmenes de Docker persistidos (`mongodb_data` y `rabbitmq_data`), `curation-agent` detecta `curationCompleted: true` y finaliza de inmediato sin re-ejecutar reglas ni gastar tokens, y `recommender` carga los artefactos guardados en pocos segundos sin reentrenar. El frontend arranca habilitado desde el primer momento.

---

## Arquitectura y redes en Docker

El stack levanta **7 contenedores** separados en **2 subredes bridge aisladas**: `public_net` e `internal_net`.

```mermaid
flowchart LR
  Browser["Navegador"] -->|SPA :3000| Frontend
  Browser -->|GraphQL :4000| GraphQL

  subgraph public_net["Red public_net"]
    Frontend["frontend (React + Nginx)"]
  end

  GraphQL["graphql-api (public_net + internal_net)"]

  subgraph internal_net["Red internal_net"]
    Mongo[("mongodb")]
    Rabbit[("rabbitmq")]
    Worker["ingestion-worker"]
    Curation["curation-agent (MCP interno)"]
    Rec["recommender (FastAPI)"]

    Rabbit -->|user.interactions| Worker
    Worker -->|escribe reseñas| Mongo
    Curation -->|MCP stdio| Mongo
    Curation -->|catalog.cleaned| Rabbit
    Rabbit -->|catalog.cleaned| Rec
    Rec -->|recs_*| Mongo
  end

  GraphQL -->|lecturas| Mongo
  GraphQL -->|user.interactions| Rabbit
  GraphQL -->|HTTP :8000| Rec
  GraphQL -->|traducción y chat| Gemini(("Gemini API"))
  Curation -->|imputación ratings| Gemini
```

### Justificación del diseño de red y desacoplamiento
- **Aislamiento del `frontend`:** pertenece únicamente a `public_net`. No comparte red con `mongodb`, `rabbitmq` ni `recommender`, por lo que no puede resolver sus nombres DNS ni conectarse directamente. Toda operación pasa por `graphql-api`.
- **Gateway único (`graphql-api`):** es el único servicio conectado a ambas redes (`public_net` e `internal_net`). Sirve consultas de lectura desde MongoDB, delega recomendaciones por HTTP a `recommender`, resuelve traducción/chat con Gemini y publica interacciones en RabbitMQ (sin exponer `GEMINI_API_KEY` ni `user_email` al cliente).
- **Ingesta asincrónica (`rabbitmq` + `ingestion-worker`):** `Mutation.submitReview` nunca escribe en MongoDB; publica un mensaje persistente con confirmación del broker en la cola durable `user.interactions`. `ingestion-worker` consume con `prefetch(10)` y confirma (`ack` manual) recién después de persistir la reseña en `reviews_clean` y recalcular `communityStats` en `movies_clean`.
- **Servicios internos sin exposición innecesaria:** `mongodb`, `ingestion-worker`, `curation-agent` y `recommender` operan exclusivamente en `internal_net` sin puertos publicados al host. En `rabbitmq` se mantiene cerrado el puerto AMQP `5672` y solo queda disponible `15672` para inspección del panel web. Además, `internal_net` conserva salida a internet para que `curation-agent` pueda consultar la API de Gemini sin tocar `public_net`.

---

## Agente de curación y uso del LLM

El microservicio `services/curation-agent` sanea el catálogo crudo sin modificar destructivamente `movies` ni `reviews`, generando `movies_clean`, `reviews_clean`, `audit_logs` y `audit_details`. Para aislar el acceso a datos, todo contacto con MongoDB pasa por un **servidor MCP propio** (`@modelcontextprotocol/sdk`, transporte stdio como proceso hijo) con validación por Zod; `graphql-api` no interviene en la curación y la clave `GEMINI_API_KEY` tampoco se expone al subproceso MCP.

El pipeline corre en dos etapas:

1. **Reglas determinísticas (R1–R8):**
   - **R1 Deduplicación de películas:** agrupa por título normalizado (sin tildes, minúsculas y espacios colapsados), año parseado e `imdb.id` (fusionando documentos sin `imdb.id` solo si el grupo es inequívoco), conserva el registro más completo y construye el mapa `oldId → canonicalId`.
   - **R2 Años y duraciones:** recupera años de 4 dígitos en strings corruptos (ej. `"2015è"`, `"circa 2013"`) y normaliza duraciones (`"120 min"`, `"1h 30m"`; valores negativos o inválidos pasan a `null`).
   - **R3 Géneros:** convierte strings delimitados (`"Action, Drama"`) en arreglos limpios sin duplicados.
   - **R4 Ratings IMDb y títulos:** normaliza `imdb.rating` (`0..10`), `imdb.votes` (enteros sin comas) y espacios sobrantes en títulos.
   - **R5 Purga de spam:** descarta reseñas vacías o textos basura (`...`, `n/a`, `???`, `1234`, `none`, `ok`, `no comment`, `idk`, `asdf`, `movie`, `asdfghjkl`, `test`) antes de llamar al LLM.
   - **R6 Fechas:** normaliza `reviews.date` (ISO, epoch en ms, `dd/mm/yyyy` y `mm/dd/yyyy`) y `movies.lastupdated` a `ISODate`, dejando en `null` las no parseables (`"yesterday"`, `"circa 2023"`).
   - **R7 Integridad referencial:** remapea `movie_id` con el diccionario de R1 y elimina reseñas huérfanas.
   - **Anonimización y R8 colisiones de votos:** convierte `usr_0000` en `user_id: ""` (conservando reseñas anónimas sin deduplicarlas) y, para usuarios reales repetidos sobre la misma película, conserva la reseña más reciente.

2. **Imputación semántica con Gemini (`Vercel AI SDK` + `Zod`):**
   - Los ratings en texto válidos (`"1".."5"`) se convierten a entero sin gastar tokens (`RATING_CAST`).
   - Las reseñas sobrevivientes con rating `null`, fuera de rango (`-1`, `0`, `6`, `10`, `100`, `999`) o no numérico se envían a Gemini en lotes secuenciales de 25 con `generateObject`, pidiendo `{ reviewId, rating: 1..5, justification }` a partir del texto en inglés de la reseña.
   - Incluye *guardrails* estrictos (descarta IDs ajenos al lote o ratings fuera de `1..5`), reintentos con backoff exponencial y *circuit breaker* tras 3 lotes fallidos consecutivos. Cada imputación queda marcada con `source: "LLM_IMPUTED"` y auditada con su comentario original y justificación en español.

### Curación sin clave de Gemini

Sin `GEMINI_API_KEY`, la curación finaliza igual, pero las reseñas sin una calificación válida quedan fuera de `reviews_clean` (siguen en la colección cruda `reviews`). El agente no vuelve a curar en arranques posteriores: para imputarlas, configurar la clave en `.env` y reinicializar con:

```bash
docker compose down -v
docker compose up --build
```

`down -v` borra los volúmenes de MongoDB y RabbitMQ.

---

## Ruta oculta de auditoría (`/audit`)

El frontend implementa la vista especializada **`/audit`** (http://localhost:3000/audit), **sin ningún enlace desde la barra de navegación, menú de usuario ni otras páginas públicas**, para que la cátedra pueda auditar el saneamiento directamente por URL:

- **Resumen macro (`Query.auditSummary`):** comparativa de volumen antes y después (`moviesInitial`/`moviesFinal`, `reviewsInitial`/`reviewsFinal`), estado del sistema y tarjetas KPI interactivas con todas las categorías de anomalías saneadas (destacando las imputaciones de Gemini LLM).
- **Detalle fila por fila (`Query.auditDetails`):** tabla paginada y filtrable por las 12 categorías de auditoría (`MOVIE_DEDUP`, `YEAR_RUNTIME`, `GENRES`, `IMDB_TITLE`, `SPAM_REVIEW`, `DATE`, `ORPHAN_REVIEW`, `DUPLICATE_VOTE`, `RATING_CAST`, `USER_ANONYMIZED`, `RATING_LLM`, `RATING_UNRESOLVED`), mostrando entidad, ID, valor anterior, valor posterior (resaltando tipos y espacios limpiados) y la regla aplicada o justificación en español emitida por Gemini. Nunca se expone `user_email`.

---

## Motor de recomendaciones

Servicio Python (`services/recommender`, solo en `internal_net`) que precomputa todo en segundo plano; cada pedido HTTP lee estructuras en memoria y hace como mucho una consulta indexada.

| Nivel | Se usa para | Técnica | Por qué |
| :--- | :--- | :--- | :--- |
| Baseline | Usuarios sin historial | Rating ponderado de IMDb, `C` = 6,67 y `m` = percentil 85 de votos | Evita que una película con pocos votos encabece el ranking. 261 películas sin rating o votos quedan fuera. |
| Contenido | «Películas similares» | TF-IDF (uni y bigramas, `min_df=2`) sobre director, reparto, géneros y sinopsis; coseno por bloques, Top-40 y re-ranking `coseno × WR/10` | No necesita reseñas: cubre las 19.155 películas, 7.026 de ellas sin ninguna reseña con usuario. |
| Colaborativo | «Recomendadas para vos» | SVD (`scikit-surprise`) sobre 58.818 reseñas; candidatas con al menos 10 reseñas (1.515) | Aprovecha el historial de los 2.000 usuarios (mínimo 10 reseñas cada uno). |

### Variedad entre usuarios

Con el SVD puro, el sesgo de cada película domina el puntaje y las listas de distintos usuarios se parecen. Por eso se ordena por `mu + bu + 0,5·bi + pu·qi`: se resta la mitad del sesgo de película **solo para ordenar**, sin cambiar las predicciones.

El costo: la media observada de lo recomendado baja de 4,50 a 4,32 estrellas. A cambio, las películas distintas en el Top-12 pasan de 453 a 796 y el solapamiento entre usuarios de 0,248 a 0,070 (medido sobre la partición de prueba).

### Evaluación

Los hiperparámetros y el re-ranking se eligieron con validación cruzada sobre el 80 % de las reseñas; los números siguientes son sobre el 20 % que no intervino en la elección. La grilla completa está en [docs/recommender-evaluation.md](docs/recommender-evaluation.md).

| Modelo | RMSE | MAE |
| :--- | ---: | ---: |
| Media global | 0.8944 | 0.7541 |
| Media global + sesgos (`BaselineOnly`) | 0.8084 | 0.6305 |
| SVD `n_factors=100, n_epochs=40, reg_all=0.02` | 0.8065 | 0.6184 |

| Ranking sobre el 20 % de prueba | Distintas | Cobertura | Jaccard | recall@12 | Media observada |
| :--- | ---: | ---: | ---: | ---: | ---: |
| λ = 0.0 | 453 | 29.9% | 0.248 | 1.16% | 4.503 |
| λ = 0.5 | 796 | 52.5% | 0.070 | 1.21% | 4.319 |

Modelo servido (ajustado con el 100 %, λ = 0.5): 842 películas distintas en el Top-12 (55.6% de las candidatas), Jaccard medio 0.065.

La ventaja sobre «media + sesgos» es pequeña en RMSE (0,2 %) y algo mayor en MAE (1,9 %), y el recall@12 (≈ 1,2 %) apenas supera al azar (≈ 0,8 %): las calificaciones del dataset aportan poca señal personal. El dataset tiene usuarios sintéticos con unas 30 reseñas cada uno (media 29,4; mediana 25), lo que limita la señal colaborativa.

```bash
docker compose run --rm --no-deps -T recommender python - < scripts/evaluate_recommender.py > docs/recommender-evaluation.md
```

### Arranques y votos nuevos

- **Primer arranque:** al terminar la curación construye todo (~10 s), lo guarda en MongoDB (`recs_similar`, `recs_user`, `recs_meta`) y recién entonces marca `READY`.
- **Arranques siguientes:** carga lo guardado sin reentrenar (~2,5 s desde que inicia el contenedor).
- **Votos nuevos:** la película calificada desaparece de las recomendaciones en la consulta siguiente. Cada `RETRAIN_INTERVAL_MIN` minutos (10) se reentrena si hubo reseñas nuevas o modificadas.

### Latencia

Medida dentro de la red interna (`docker compose exec -T recommender python - < scripts/bench_recommender.py`):

| Endpoint | p95 en reposo | p95 durante un reentrenamiento |
| :--- | ---: | ---: |
| Por usuario | 2,1 ms | 50 ms |
| Similares | 1,7 ms | 50 ms |

Durante el reentrenamiento posterior a un voto (~2 s), el p95 es de 50 ms, con picos aislados mayores que pueden superar los 100 ms (máximo observado: 263 ms).

### Limitaciones

- La calidad IMDb solo reordena similares entre películas muy votadas, porque `m` es alto (33.258 votos).
- La construcción completa llega a unos 470 MB de memoria.
- La primera compilación de la imagen tarda varios minutos (`scikit-surprise` se compila).

---

## Integraciones con LLM en el frontend

Todas las llamadas al LLM se ejecutan en el backend (`graphql-api` usando Vercel AI SDK + Gemini), sin exponer claves API en el navegador:

- **Traducción dinámica multilingüe (`Query.translateMovie`):** desde la ficha de cualquier película se puede traducir al **español, portugués, francés, italiano o alemán** tanto la sinopsis (`plot` / `fullplot`) como las reseñas paginadas de la comunidad, preservando el título original de la película y los nombres propios de actores, directores y personajes. El resultado se cachea en sesión por idioma y página, con botón para volver al texto original en cualquier momento.
- **Asistente cinéfilo conversacional (`Mutation.askCinephile`):** panel lateral accesible desde el botón flotante en la interfaz. Acepta consultas en lenguaje natural con historial de conversación y opera en tres pasos: interpreta el pedido en un plan de búsqueda estructurado, recupera candidatas reales del catálogo en MongoDB (consultando además al `recommender` cuando el usuario pide títulos similares a una película que ya vio y considerando su historial reciente) y redacta la respuesta en español devolviendo tarjetas navegables hacia las fichas del catálogo.
