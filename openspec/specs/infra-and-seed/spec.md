# infra-and-seed Specification

## Purpose

Establece y valida la infraestructura fundacional de contenedores, aislamiento de red, persistencia de datos, broker de mensajería y entorno de análisis exploratorio para el catálogo crudo de DCIC-Flix26.

## Requirements

### Requirement: Aislamiento de Redes y Topología Docker
El sistema SHALL orquestar los servicios mediante Docker Compose declarando exactamente dos redes puente independientes: `public_net` para servicios de acceso público e `internal_net` para persistencia, broker y comunicación interna entre microservicios.

#### Scenario: Contenedores conectados a la red interna
- **WHEN** se inicia el stack de infraestructura base mediante Docker Compose
- **THEN** los servicios `mongodb` y `rabbitmq` se ejecutan exclusivamente en la red `internal_net` y `public_net` permanece definida para los futuros servicios públicos.

### Requirement: Persistencia y Healthcheck de MongoDB
El servicio `mongodb` SHALL utilizar la imagen oficial de MongoDB de Docker Hub, montar un volumen persistente para `/data/db`, exponer un healthcheck operativo y aprovisionar la base de datos `dcic_flix` durante el primer arranque.

#### Scenario: Verificación de estado saludable y persistencia de MongoDB
- **WHEN** el contenedor de MongoDB finaliza su inicio
- **THEN** el comando de healthcheck basado en `mongosh` reporta estado `healthy` y los datos residen en el volumen nombrado correspondiente.

### Requirement: Persistencia y Healthcheck de RabbitMQ
El servicio `rabbitmq` SHALL utilizar la imagen oficial `rabbitmq:4-management`, montar un volumen persistente para `/var/lib/rabbitmq` y disponer de un healthcheck activo.

#### Scenario: Verificación de estado saludable de RabbitMQ
- **WHEN** el contenedor de RabbitMQ inicia sus procesos
- **THEN** el comando de healthcheck basado en `rabbitmq-diagnostics ping` reporta estado `healthy`.

### Requirement: Carga Semilla de Colecciones Crudas
El script de inicialización montado en `/docker-entrypoint-initdb.d/` SHALL importar las colecciones crudas `movies` (~20.000 documentos) y `reviews` (~61.000 documentos) en la base de datos `dcic_flix` sin pérdida de registros ni alteraciones destructivas, creando los índices iniciales por `title`, `year`, `movie_id` y `user_id`.

#### Scenario: Inicialización exitosa de base de datos semilla
- **WHEN** MongoDB arranca por primera vez sin datos previos
- **THEN** se crean las colecciones `movies` y `reviews` en `dcic_flix` con la cantidad total esperada de documentos e índices requeridos.

### Requirement: Entorno de Exploración Analítica de Datos Crudos
El sistema SHALL proveer un script de exploración en `scripts/` que permita inspeccionar los documentos crudos de `movies` y `reviews`, identificando anomalías estructurales de tipos, formatos Extended JSON, runtimes no numéricos o negativos, años inválidos y valores nulos antes de la fase de curación.

#### Scenario: Detección y documentación de inconsistencias de datos
- **WHEN** se ejecuta el análisis exploratorio sobre los conjuntos crudos
- **THEN** se cuantifican y documentan los patrones corruptos específicos que deben ser subsanados en el agente de curación.

### Requirement: Conservación de Colas ante Recreación del Contenedor
El servicio `rabbitmq` SHALL declarar un `hostname` fijo, de modo que las colas durables y sus mensajes persistentes guardados en el volumen se recuperen al recrear el contenedor.

#### Scenario: Mensaje pendiente tras recrear el stack
- **WHEN** hay un mensaje persistente sin consumir en `user.interactions`, se ejecuta `docker compose down` sin `-v` y luego `docker compose up`
- **THEN** el mensaje sigue en la cola.

### Requirement: Contenedor del Motor de Recomendaciones
El servicio `recommender` SHALL conectarse únicamente a `internal_net`, sin puertos publicados al host, esperar a `mongodb` y `rabbitmq` saludables y declarar un `healthcheck` que no dependa de que el sistema esté en `READY`. No SHALL requerir volúmenes propios.

#### Scenario: Aislamiento del recomendador
- **WHEN** se inspecciona la configuración de Docker Compose
- **THEN** `recommender` pertenece solo a `internal_net`, no publica puertos ni monta volúmenes y tiene `healthcheck`.

#### Scenario: Saludable durante la construcción
- **WHEN** el recomendador está esperando el catálogo o construyendo
- **THEN** el contenedor figura saludable y `docker compose up` no queda bloqueado.

### Requirement: Contenedor del Frontend y Aislamiento de Red
El servicio `frontend` SHALL empaquetar la SPA compilada detrás de un servidor web con soporte de fallback SPA para rutas cliente (`/movie/:id`, `/audit`), publicarse en el host mediante `FRONTEND_PORT` (por defecto `3000`), esperar a que `graphql-api` esté saludable y conectarse **únicamente** a `public_net`. El contenedor `frontend` MUST NOT pertenecer a `internal_net` ni tener conectividad de red o resolución DNS hacia `mongodb`, `rabbitmq` o `recommender`.

#### Scenario: Aislamiento estricto del contenedor frontend
- **WHEN** se inspecciona la configuración de Docker Compose y se intenta resolver o alcanzar `mongodb`, `rabbitmq` o `recommender` desde dentro del contenedor `frontend`
- **THEN** `frontend` pertenece exclusivamente a `public_net` y todo intento de resolución DNS o conexión hacia los servicios de `internal_net` es rechazado a nivel de red.

#### Scenario: Recarga directa en rutas SPA desde el contenedor
- **WHEN** un navegador accede o recarga directamente las URLs `/audit` o `/movie/<id>` servidas por el contenedor `frontend`
- **THEN** el servidor web entrega `index.html` con estado HTTP 200 permitiendo que el enrutador cliente renderice la vista correspondiente.
