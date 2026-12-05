## 1. Base del Servicio y Docker

- [x] 1.1 Crear `services/recommender/` con `requirements.txt` (árbol completo fijado, `design.md` §10), `Dockerfile` en dos etapas, `.dockerignore`, `app/__init__.py`, `app/config.py` y `app/db.py`. Verificar con `docker build`, `pip check` dentro de la imagen y un ajuste SVD mínimo.

## 2. Algoritmos (funciones puras)

- [x] 2.1 `app/baseline.py` (elegibilidad, `C`, `m`, WR, desempates, 200 primeras) y `tests/test_baseline.py` (rating nulo, votos nulos o cero, exclusión del cálculo de `C` y `m`).
- [x] 2.2 `app/content.py` (*soup*, TF-IDF, coseno por bloques, Top-40, re-ranking con `WR/10` y *fallback* `C`) y `tests/test_content.py` (tokens de nombres y géneros, exclusión propia, sin repetidos, WR nulo, resultado igual con distinto tamaño de bloque).
- [x] 2.3 `app/collaborative.py` (exclusión de anónimas, SVD, candidatas `N = 10`, predicción vectorizada, penalización de `bi`, exclusión de vistas, Top-30) y `tests/test_collaborative.py` (coincidencia con `predict()`, reproducibilidad, anónimas fuera).

## 3. Persistencia, Ciclo de Vida y API

- [x] 3.1 `app/store.py` (colecciones temporales + `rename`, `recs_meta` al final, validación y carga) y `tests/test_store.py` para la regla de validez con datos simulados.
- [x] 3.2 `app/builder.py` (instantánea inmutable, `reconcile()` según la tabla de `design.md` §3, hilo único, reintentos, escritura condicionada de `READY`) y `tests/test_builder.py` que recorra cada fila de la tabla con dependencias simuladas.
- [x] 3.3 `app/consumer.py` (hilo propio, `ack` al recibir, reconexión).
- [x] 3.4 `app/api.py` y `app/main.py` (tres endpoints, acotado de `limit`, filtrado de vistas por request con degradación) y `tests/test_api.py` para la tabla de `design.md` §5.
- [x] 3.5 Ejecutar todos los tests dentro de la imagen: `python -m unittest discover -s tests`.

## 4. Integración y Documentación

- [x] 4.1 Agregar `recommender` a `docker-compose.yml` y `RETRAIN_INTERVAL_MIN=10` a `.env.example`. Verificar con `docker compose config`.
- [x] 4.2 Simplificar `services/graphql-api/src/recommenderClient.js` al formato `{ movie_ids, strategy }` y `limit` máximo 30. Verificar con `node --check`.
- [x] 4.3 `scripts/evaluate_recommender.py` (80/20, grilla con validación cruzada solo sobre el 80 %, cobertura, Jaccard y re-ranking); ejecutarlo, guardar `docs/recommender-evaluation.md` y fijar los parámetros elegidos.
- [x] 4.4 `scripts/bench_recommender.py` (p50/p95/p99 por endpoint, códigos de estado).
- [x] 4.5 `README.md`: estrategia algorítmica y por qué (enunciado §6), artefactos y *warm start*, tabla de evaluación, latencias medidas y limitaciones de `design.md`.
- [x] 4.6 Comprobar que `docs/architecture.md` y `AGENTS.md` coinciden con lo implementado.

## 5. Verificación End-to-End

Comandos para Git Bash desde la raíz. Registrar la salida de cada punto. La curación no se repite: no se llama a Gemini.

- [x] 5.1 **Construcción completa:** borrar `recs_similar`, `recs_user` y `recs_meta`, poner `system_state.status = "INDEXING"` (con `curationCompleted: true`) y `docker compose up -d --force-recreate --no-deps curation-agent recommender`. El agente republica `catalog.cleaned`, el recomendador construye una sola vez, ignora el evento duplicado y llega a `READY`; existen 19.155 documentos en `recs_similar`, uno por usuario con historial en `recs_user` y `recs_meta` con métricas.
- [x] 5.2 **Contrato:** consultar desde `internal_net` usuario conocido, usuario desconocido, película conocida, id inválido y `limit=100`; consultar `recommendedMovies` y `similarMovies` por GraphQL.
- [x] 5.3 **Latencia:** `docker compose exec -T recommender python - < scripts/bench_recommender.py`; p95 < 100 ms en ambos endpoints.
- [x] 5.4 **Voto nuevo:** tomar la primera recomendación de un usuario, calificarla con `submitReview` y comprobar que desaparece en la consulta siguiente. Con `RETRAIN_INTERVAL_MIN=1`, observar el reentrenamiento, repetir la medición de latencia mientras corre (p95 < 100 ms) y comprobar que `recs_meta` se actualiza y el estado sigue en `READY`. Cambiar ese mismo voto también reentrena. Un intervalo posterior sin cambios no reentrena. Al final, borrar la reseña de prueba.
- [x] 5.5 **Warm start:** con el conteo ya estabilizado, `docker compose down && docker compose up -d`. Mostrar los logs: carga desde artefactos, sin entrenamiento, con el tiempo transcurrido (pocos segundos) y `READY` sin pasar por `INDEXING`.
- [x] 5.6 **Evento duplicado:** publicar un `CATALOG_CLEANED` en `catalog.cleaned` y mostrar el log de ignorado, la cola en cero y `recs_meta.builtAt` sin cambios.
- [x] 5.7 **Recuperación:** borrar `recs_meta` y reiniciar `recommender`: pasa a `INDEXING`, `/health` responde durante la construcción, reconstruye y vuelve a `READY`. Reiniciar `rabbitmq` y comprobar que el consumidor reconecta.
- [x] 5.8 **Aislamiento:** `docker compose ps` sin puertos publicados para `recommender`; red única `internal_net`.

## 6. Antes de la Entrega

- [ ] 6.1 Arranque en frío real con `docker compose down -v && docker compose up --build` (borra los volúmenes y repite la curación con Gemini). Requiere confirmación.
