## ADDED Requirements

### Requirement: Contenedor del Frontend y Aislamiento de Red
El servicio `frontend` SHALL empaquetar la SPA compilada detrás de un servidor web con soporte de fallback SPA para rutas cliente (`/movie/:id`, `/audit`), publicarse en el host mediante `FRONTEND_PORT` (por defecto `3000`), esperar a que `graphql-api` esté saludable y conectarse **únicamente** a `public_net`. El contenedor `frontend` MUST NOT pertenecer a `internal_net` ni tener conectividad de red o resolución DNS hacia `mongodb`, `rabbitmq` o `recommender`.

#### Scenario: Aislamiento estricto del contenedor frontend
- **WHEN** se inspecciona la configuración de Docker Compose y se intenta resolver o alcanzar `mongodb`, `rabbitmq` o `recommender` desde dentro del contenedor `frontend`
- **THEN** `frontend` pertenece exclusivamente a `public_net` y todo intento de resolución DNS o conexión hacia los servicios de `internal_net` es rechazado a nivel de red.

#### Scenario: Recarga directa en rutas SPA desde el contenedor
- **WHEN** un navegador accede o recarga directamente las URLs `/audit` o `/movie/<id>` servidas por el contenedor `frontend`
- **THEN** el servidor web entrega `index.html` con estado HTTP 200 permitiendo que el enrutador cliente renderice la vista correspondiente.
