# async-ingestion Specification

## Purpose

Define el procesamiento asincrónico, confiable y desacoplado de interacciones de usuarios (votos y comentarios) desde RabbitMQ hacia MongoDB mediante el microservicio `ingestion-worker`, asegurando cero pérdida de mensajes y actualización consistente de estadísticas comunitarias.

## Requirements

### Requirement: Aislamiento y Consumo Confiable de RabbitMQ
El servicio `ingestion-worker` SHALL ejecutarse exclusivamente en la red `internal_net` sin puertos expuestos al host, declarar la cola `user.interactions` como durable (`durable: true`), configurar un límite de flujo `prefetch(10)` y reconectarse automáticamente si RabbitMQ o MongoDB no están disponibles temporalmente.

#### Scenario: Inicio del worker y suscripción a la cola durable
- **WHEN** `ingestion-worker` inicia luego de que `mongodb` y `rabbitmq` alcanzan estado `healthy`
- **THEN** el worker conecta a ambos servicios por `internal_net`, asegura la existencia de la cola durable `user.interactions` y comienza a consumir mensajes con `prefetch(10)`.

### Requirement: Persistencia Idempotente y Actualización de Estadísticas Comunitarias
Por cada mensaje válido recibido de `user.interactions`, `ingestion-worker` SHALL realizar una escritura upsert en `reviews_clean` indexada por `(user_id, movie_id)` marcando `source: "USER_LIVE"`, y recalcular `communityStats.avgRating` y `communityStats.reviewCount` en el documento correspondiente de `movies_clean`.

#### Scenario: Persistencia de nueva reseña y actualización de métricas
- **WHEN** llega a `user.interactions` un mensaje válido con `userId`, `userName`, `movieId`, `rating`, `comment` y `date`
- **THEN** el worker guarda o actualiza la reseña en `reviews_clean` con `source: "USER_LIVE"` y actualiza `communityStats` en `movies_clean` reflejando el nuevo promedio y conteo total de reseñas.

#### Scenario: Idempotencia ante voto repetido del mismo usuario
- **WHEN** un mismo `userId` envía dos reseñas sucesivas para el mismo `movieId`
- **THEN** el worker actualiza la reseña existente en `reviews_clean` en lugar de duplicar registros y mantiene consistente `communityStats.reviewCount`.

### Requirement: Confirmación Manual Post-Escritura y Manejo de Errores
El servicio `ingestion-worker` SHALL emitir `channel.ack` únicamente después de confirmar la persistencia exitosa en MongoDB. Ante errores transitorios de base de datos SHALL reencolar el mensaje (`nack` con `requeue: true`), y ante payloads estructuralmente inválidos o películas inexistentes SHALL descartar el mensaje sin reencolar (`nack` con `requeue: false`) registrando el motivo en los logs.

#### Scenario: Confirmación manual tras escritura confirmada
- **WHEN** MongoDB confirma el upsert en `reviews_clean` y la actualización de `movies_clean`
- **THEN** el worker envía `channel.ack` a RabbitMQ y el mensaje es removido de la cola.

#### Scenario: Preservación de mensaje ante fallo transitorio de MongoDB
- **WHEN** ocurre un error de conexión o escritura transitoria contra MongoDB durante el procesamiento de un mensaje
- **THEN** el worker no envía `ack` y ejecuta `nack` con `requeue: true` para evitar la pérdida del voto.

#### Scenario: Descarte controlado de mensaje malformado
- **WHEN** un mensaje en `user.interactions` no es JSON válido o incumple el esquema requerido (`rating` fuera de `1..5`, `movieId` inválido o campos obligatorios ausentes)
- **THEN** el worker registra el error en consola y ejecuta `nack` con `requeue: false` para impedir bucles infinitos de reintento.
