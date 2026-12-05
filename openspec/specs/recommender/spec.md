# recommender Specification

## Purpose
Define el comportamiento observable del motor de recomendaciones (`recommender`): ciclo de vida, persistencia de resultados, algoritmos, contrato HTTP, latencia y evaluación.

## Requirements

### Requirement: Construcción Inicial y Habilitación del Sistema
El `recommender` SHALL construir las recomendaciones cuando `curationCompleted` sea `true`, persistirlas y solo después escribir `system_state.status = "READY"`. Mientras construye por primera vez el estado SHALL permanecer en `INDEXING`. Ningún otro servicio escribe `READY`.

#### Scenario: Arranque en frío disparado por el evento
- **WHEN** el recomendador recibe `catalog.cleaned` con `curationCompleted: true` y estado `INDEXING`
- **THEN** construye y persiste las recomendaciones y el estado pasa a `READY`.

#### Scenario: Arranque con la curación ya terminada
- **WHEN** el recomendador inicia con `curationCompleted: true` y estado `INDEXING` sin mensajes en la cola
- **THEN** construye sin esperar el evento y el estado pasa a `READY`.

#### Scenario: Curación todavía en curso
- **WHEN** el recomendador inicia con `curationCompleted` distinto de `true`
- **THEN** no construye nada, no modifica el estado y queda esperando el evento.

#### Scenario: Fallo durante la construcción
- **WHEN** la construcción inicial falla
- **THEN** el estado sigue en `INDEXING`, el proceso permanece vivo y reintenta.

### Requirement: Persistencia de Resultados y Warm Start sin Reentrenamiento
Los resultados precomputados SHALL persistirse en MongoDB (`recs_similar`, `recs_user`, `recs_meta`) identificados por la fecha de finalización de la curación, la cantidad de reseñas curadas y su fecha de última modificación. Al arrancar con artefactos vigentes, el servicio SHALL cargarlos sin reentrenar ni recalcular similitudes. Si faltan, están incompletos o pertenecen a otra curación, SHALL reconstruirlos.

#### Scenario: Segundo arranque
- **WHEN** se reinicia el sistema con los volúmenes persistidos y sin reseñas nuevas
- **THEN** el recomendador responde recomendaciones a los pocos segundos de iniciar, sus logs indican carga desde artefactos sin entrenamiento y el estado permanece en `READY`.

#### Scenario: Artefactos ausentes o de otra curación
- **WHEN** el recomendador inicia y los artefactos faltan, están incompletos o su fecha de curación no coincide
- **THEN** el estado queda en `INDEXING` mientras reconstruye todo y vuelve a `READY` al terminar.

#### Scenario: Segundo arranque con reseñas nuevas
- **WHEN** el recomendador inicia en estado `READY` con artefactos de la misma curación pero reseñas nuevas o modificadas
- **THEN** sirve de inmediato los resultados persistidos, mantiene `READY` y actualiza en segundo plano las recomendaciones personalizadas.

### Requirement: Consumo Idempotente de catalog.cleaned
El recomendador SHALL confirmar cada mensaje de `catalog.cleaned` al recibirlo, construir fuera del hilo de mensajería y tolerar duplicados. SHALL reconectarse a RabbitMQ si la conexión se pierde.

#### Scenario: Evento duplicado
- **WHEN** llega `catalog.cleaned` y las recomendaciones vigentes ya corresponden a la curación y reseñas actuales, o ya hay una construcción en curso
- **THEN** el mensaje se confirma, no se inicia otra construcción por él y el estado no cambia.

#### Scenario: Caída de RabbitMQ
- **WHEN** la conexión con RabbitMQ se interrumpe y luego se restablece
- **THEN** el consumidor vuelve a escuchar la cola sin reiniciar el servicio y la API HTTP sigue respondiendo entretanto.

### Requirement: Contrato HTTP Único
`GET /recommendations/user/{user_id}` y `GET /recommendations/similar/{movie_id}` SHALL responder `{ "movie_ids": [string], "strategy": "svd" | "baseline" | "content" }`, con los ids ordenados por relevancia, `limit` por defecto 12 y acotado al rango `1..30`. Usuarios, películas o ids desconocidos o inválidos SHALL responder 200, nunca 500.

#### Scenario: Límite excesivo
- **WHEN** se pide `limit=100`
- **THEN** la respuesta es 200 con 30 ids como máximo.

#### Scenario: Usuario desconocido
- **WHEN** se pide recomendaciones de un `user_id` sin historial
- **THEN** la respuesta es 200 con la lista baseline y `strategy: "baseline"`.

#### Scenario: Película desconocida
- **WHEN** se pide similares de un id inexistente o mal formado
- **THEN** la respuesta es 200 con `movie_ids: []` y `strategy: "content"`.

#### Scenario: Consulta antes de estar listo
- **WHEN** se consulta antes de que haya recomendaciones cargadas
- **THEN** la respuesta es 200 con `movie_ids: []`.

### Requirement: Salud del Proceso
`GET /health` SHALL responder 200 mientras el proceso esté vivo, sin esperar a `READY`, e informar el estado interno (esperando catálogo, construyendo, listo o con error) y si hay un reentrenamiento en curso.

#### Scenario: Salud durante la construcción
- **WHEN** se consulta `/health` mientras se construye
- **THEN** responde 200 indicando que no está listo y que está construyendo.

### Requirement: Latencia de Consulta
Los dos endpoints de recomendación SHALL responder con p95 inferior a 100 ms medido dentro de la red interna, y SHALL seguir respondiendo durante un reentrenamiento. Ningún request HTTP SHALL entrenar modelos ni calcular similitudes.

#### Scenario: Medición en reposo y durante reentrenamiento
- **WHEN** se miden ambos endpoints sobre usuarios y películas reales, en reposo y durante un reentrenamiento
- **THEN** el p95 es inferior a 100 ms y no hay respuestas con error.

### Requirement: Baseline Ponderado de IMDb
El ranking baseline SHALL ordenar por `WR = v/(v+m)·R + m/(v+m)·C`, con `C` la media de `imdb.rating` y `m` el percentil 85 de `imdb.votes`, ambos calculados solo sobre películas con `imdb.rating` e `imdb.votes` numéricos y votos mayores que cero. Las demás películas SHALL quedar fuera del ranking baseline.

#### Scenario: Película sin rating o sin votos
- **WHEN** una película no tiene `imdb.rating` o `imdb.votes`
- **THEN** no aparece en el ranking baseline ni influye en `C` ni en `m`.

### Requirement: Películas Similares por Contenido
Los similares SHALL obtenerse de directores, reparto, géneros y sinopsis, reordenando los candidatos más afines por similitud ponderada con el rating WR. La propia película SHALL excluirse. Una película sin WR SHALL ponderarse con `C`.

#### Scenario: Similares de una película
- **WHEN** se piden similares de una película del catálogo
- **THEN** la lista no contiene a esa película ni ids repetidos.

### Requirement: Recomendaciones Personalizadas
Las personalizadas SHALL basarse en filtrado colaborativo sobre las reseñas con `user_id` no vacío, de forma reproducible, proponiendo solo películas con al menos 10 reseñas con usuario y que el usuario no haya calificado. El orden SHALL atenuar el peso del sesgo de cada película para que las listas de distintos usuarios no converjan: sobre el Top-12 de todos los usuarios, la cobertura de candidatas SHALL ser al menos del 30 % y el solapamiento medio (Jaccard) entre usuarios no mayor que 0,10, medidos con el script de evaluación.

#### Scenario: Variedad entre usuarios
- **WHEN** se ejecuta el script de evaluación sobre la base curada
- **THEN** el modelo servido cumple la cobertura mínima y el solapamiento máximo.

#### Scenario: Reseñas anónimas
- **WHEN** existen reseñas con `user_id` vacío
- **THEN** no participan del entrenamiento ni del conteo de candidatas y no existe un perfil recomendado para ellas.

#### Scenario: Usuario con historial
- **WHEN** se piden recomendaciones de un usuario con reseñas
- **THEN** la respuesta tiene `strategy: "svd"` y no incluye películas que ya calificó.

### Requirement: Votos Nuevos y Reentrenamiento en Segundo Plano
En cada consulta de usuario el sistema SHALL excluir las películas que ese usuario ya calificó, incluidas las calificadas después del último entrenamiento. Cada `RETRAIN_INTERVAL_MIN` minutos (por defecto 10), y solo si cambió la cantidad de reseñas curadas o su fecha máxima de modificación (`updatedAt`), SHALL reentrenar en segundo plano, reemplazar los resultados de forma atómica y actualizar los persistidos, sin abandonar `READY`.

#### Scenario: Voto sobre una película recomendada
- **WHEN** un usuario califica una película de sus recomendaciones y la ingesta la persiste
- **THEN** la siguiente consulta ya no la incluye, sin esperar al reentrenamiento.

#### Scenario: Intervalo sin cambios
- **WHEN** transcurre el intervalo sin reseñas nuevas ni modificadas
- **THEN** no se reentrena.

#### Scenario: Cambio de un voto existente
- **WHEN** un usuario cambia la calificación de una película ya calificada y transcurre el intervalo
- **THEN** se reentrena aunque la cantidad de reseñas no haya cambiado.

#### Scenario: Reentrenamiento con reseñas nuevas
- **WHEN** transcurre el intervalo y hay reseñas nuevas
- **THEN** los resultados se actualizan y persisten mientras la API sigue respondiendo y el estado permanece en `READY`.

### Requirement: Evaluación Offline
El repositorio SHALL incluir un script ejecutable a demanda que elija la configuración del modelo colaborativo usando solo una partición de entrenamiento del 80 % (validación cruzada) y reporte RMSE y MAE sobre el 20 % restante contra un baseline de media global más sesgos, junto con cobertura y solapamiento del Top-12. Los resultados SHALL quedar escritos en el repositorio y el `README.md`. La evaluación no corre en el arranque.

#### Scenario: Ejecución de la evaluación
- **WHEN** se ejecuta el script sobre la base curada
- **THEN** produce la grilla con RMSE, MAE, cobertura y Jaccard, el estudio de re-ranking si corresponde y los resultados finales sobre la partición de prueba.
