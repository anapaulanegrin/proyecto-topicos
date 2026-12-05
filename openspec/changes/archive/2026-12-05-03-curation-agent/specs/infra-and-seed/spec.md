## ADDED Requirements

### Requirement: Conservación de Colas ante Recreación del Contenedor
El servicio `rabbitmq` SHALL declarar un `hostname` fijo, de modo que las colas durables y sus mensajes persistentes guardados en el volumen se recuperen al recrear el contenedor.

#### Scenario: Mensaje pendiente tras recrear el stack
- **WHEN** hay un mensaje persistente sin consumir en `user.interactions`, se ejecuta `docker compose down` sin `-v` y luego `docker compose up`
- **THEN** el mensaje sigue en la cola.
