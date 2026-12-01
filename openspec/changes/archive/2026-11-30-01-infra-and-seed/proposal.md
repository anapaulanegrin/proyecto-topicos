## Why

Para sentar las bases operativas del proyecto DCIC-Flix26, es mandatorio establecer la infraestructura principal de persistencia y mensajería desacoplada mediante Docker Compose antes del desarrollo de los microservicios. Asimismo, se requiere un entorno de exploración analítica (`notebooks/`) que analice exhaustivamente los documentos crudos de `movies` (~20.000) y `reviews` (~61.000), identificando patrones de corrupción e inconsistencias estructurales que orientarán el posterior diseño del agente de curación (`curation-agent`).

## What Changes

- Configuración de `docker-compose.yml` con topología de red aislada:
  - `public_net`: red accesible para servicios públicos (API Gateway / Frontend).
  - `internal_net`: subred interna y aislada para la comunicación entre microservicios, bases de datos y broker.
- Definición de servicios base con persistencia y monitoreo:
  - `mongodb`: Imagen oficial `mongo`, conectada a `internal_net`, con volumen persistente (`mongodb_data`), montaje del dataset semilla en `/docker-entrypoint-initdb.d/` y healthcheck basado en `mongosh`.
  - `rabbitmq`: Imagen oficial `rabbitmq:4-management`, conectada a `internal_net`, con volumen persistente (`rabbitmq_data`) y healthcheck basado en `rabbitmq-diagnostics ping`.
- Corrección y estandarización del script de inicialización del dataset (`dataset/mongo-init.sh`):
  - Ajuste del nombre canónico de la base de datos a `dcic_flix` (conforme a `docs/architecture.md`).
  - Resolución de las rutas de carga para los archivos `movies.json` y `reviews.json` alojados en `./dataset/`.
  - Creación de índices iniciales de lectura e integridad en colecciones semilla.
- Creación de laboratorio exploratorio en `notebooks/`:
  - Notebook interactivo (`dataset_exploration.ipynb`) para examinar la distribución, anomalías de tipos, fechas corruptas, ratings fuera de rango, runtimes anómalos y duplicados en `movies` y `reviews`.

## Capabilities

### New Capabilities
- `infra-and-seed`: Especifica la topología de contenedores, subredes, configuración de persistencia, healthchecks de MongoDB y RabbitMQ, así como el protocolo de inicialización de datos y el análisis exploratorio preliminar del dataset crudo.

### Modified Capabilities
<!-- No existing capabilities to modify at this initial phase -->

## Impact

- `docker-compose.yml`: Archivo raíz de orquestación de servicios e infraestructura.
- `dataset/mongo-init.sh`: Script de aprovisionamiento automático de MongoDB.
- `notebooks/`: Directorio de trabajo analítico y scripts de validación del dataset crudo.
- Archivos `.env` y `.env.example`: Variables de entorno asociadas a puertos, credenciales y nombres de base de datos.
