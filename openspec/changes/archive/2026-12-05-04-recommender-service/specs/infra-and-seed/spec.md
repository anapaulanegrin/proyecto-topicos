## ADDED Requirements

### Requirement: Contenedor del Motor de Recomendaciones
El servicio `recommender` SHALL conectarse únicamente a `internal_net`, sin puertos publicados al host, esperar a `mongodb` y `rabbitmq` saludables y declarar un `healthcheck` que no dependa de que el sistema esté en `READY`. No SHALL requerir volúmenes propios.

#### Scenario: Aislamiento del recomendador
- **WHEN** se inspecciona la configuración de Docker Compose
- **THEN** `recommender` pertenece solo a `internal_net`, no publica puertos ni monta volúmenes y tiene `healthcheck`.

#### Scenario: Saludable durante la construcción
- **WHEN** el recomendador está esperando el catálogo o construyendo
- **THEN** el contenedor figura saludable y `docker compose up` no queda bloqueado.
