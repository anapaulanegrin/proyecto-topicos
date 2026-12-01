## Context

El proyecto DCIC-Flix26 requiere desplegar su infraestructura base garantizando aislamiento estricto de redes y persistencia según lo definido en `docs/architecture.md` y `AGENTS.md`. La persistencia principal recae en MongoDB (almacenando el dataset crudo en `dataset`) y RabbitMQ como message broker para eventos e interacciones. Previo a la implementación del agente de curación (`curation-agent`), es crítico contar con un laboratorio analítico en `notebooks/` para clasificar y cuantificar todas las anomalías y corrupciones en las colecciones crudas `movies` (~20.000) y `reviews` (~61.000).

## Goals / Non-Goals

**Goals:**
- Configurar `docker-compose.yml` con las redes `public_net` e `internal_net`.
- Configurar servicios `mongodb` y `rabbitmq` en `internal_net` con volúmenes persistentes nombrados y healthchecks robustos.
- Adaptar `dataset/mongo-init.sh` para importar correctamente los archivos en la base de datos `dataset`, contemplando la disposición real de los archivos (`dataset/movies.json/movies.json` y `dataset/reviews.json/reviews.json`).
- Crear el directorio `notebooks/` con un notebook y script de exploración para identificar formatos Extended JSON, tipos inválidos (p. ej. `runtime` string o negativo), fechas anómalas, años inválidos y perfiles de datos corruptos.

**Non-Goals:**
- Implementar los microservicios de aplicación (`graphql-api`, `ingestion-worker`, `curation-agent`, `recommender`, `frontend`), pertenecientes a fases 02 a 05.
- Aplicar transformaciones o limpiezas destructivas al dataset semilla en esta etapa.

## Decisions

### 1. Topología de Redes en Docker Compose
- **Decisión:** Declarar `public_net` e `internal_net` como redes tipo `bridge`. Los servicios `mongodb` y `rabbitmq` se asignan exclusivamente a `internal_net`.
- **Alternativas consideradas:** Usar una sola red por defecto. Se descarta porque violaría la regla de aislamiento mandatoria de `AGENTS.md`.

### 2. Detección y Carga del Dataset en `mongo-init.sh`
- **Decisión:** Ajustar `dataset/mongo-init.sh` para detectar si los archivos JSON se encuentran directamente en `/docker-entrypoint-initdb.d/` o dentro de sus subcarpetas correspondientes (`movies.json/movies.json` y `reviews.json/reviews.json`), apuntando estrictamente a la base de datos `dataset`.
- **Alternativas consideradas:** Reorganizar los archivos a mano fuera del contenedor. Se prefiere hacer el script resiliente a ambas rutas para no romper compatibilidad en ningún host.

### 3. Mecanismo de Healthchecks
- **Decisión:**
  - `mongodb`: `mongosh --eval 'db.runCommand("ping").ok' --quiet` con intervalo de 10s, timeout 5s y 5 reintentos.
  - `rabbitmq`: `rabbitmq-diagnostics -q ping` con intervalo de 10s, timeout 5s y 5 reintentos.
- **Alternativas consideradas:** Comprobación simple de puerto TCP con netcat/curl. Se descarta en favor de comandos CLI nativos que verifican el estado operacional real del demonio.

### 4. Laboratorio Analítico en `notebooks/`
- **Decisión:** Crear `notebooks/dataset_exploration.ipynb` utilizando `pandas` / `json` para procesar muestras y distribuciones completas de `movies.json` y `reviews.json`, documentando las anomalías observadas en un reporte markdown de conclusiones.
- **Alternativas consideradas:** Script simple de Node.js. Se opta por notebook para permitir visualizaciones, conteos estadísticos reproducibles e interactividad para el equipo.

## Risks / Trade-offs

- **[Riesgo] Formatos Extended JSON ($oid, $date, $numberInt) no parseados nativamente por librerías estándar en Python** → **Mitigación:** Utilizar utilidades específicas de decodificación o `bson.json_util` / parseadores estructurados en el notebook.
- **[Riesgo] Carga de volumen con datos incompletos en caso de interrupción del contenedor en primer arranque** → **Mitigación:** Asegurar que el healthcheck refleje la salud del servicio y documentar la necesidad de `docker compose down -v` si se desea reinicializar la persistencia desde cero.
