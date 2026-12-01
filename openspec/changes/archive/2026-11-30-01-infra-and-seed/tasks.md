## 1. Infraestructura y Redes Docker Compose

- [x] 1.1 Configurar variables de entorno requeridas en `.env.example` y sincronizar `.env` con credenciales y puertos por defecto. Verificar con `docker compose config`.
- [x] 1.2 Declarar en `docker-compose.yml` las dos redes aisladas (`public_net` e `internal_net`), volúmenes persistentes (`mongodb_data`, `rabbitmq_data`) y los servicios `mongodb` y `rabbitmq` con sus respectivos healthchecks. Verificar que la configuración sea válida mediante `docker compose config`.

## 2. Aprovisionamiento y Carga Semilla

- [x] 2.1 Adaptar `dataset/mongo-init.sh` para apuntar canónicamente a la base de datos `dcic_flix`, resolver correctamente las rutas de los archivos JSON sin descompresiones redundantes y crear los índices requeridos. Verificar sintaxis y permisos de ejecución del script.
- [x] 2.2 Iniciar los contenedores con `docker compose up -d`, esperar a que ambos reporten estado `healthy` y verificar con `mongosh` que las colecciones `movies` (~20.000) y `reviews` (~61.000) se hayan cargado íntegramente.

## 3. Laboratorio Analítico en Scripts

- [x] 3.1 Crear el directorio `scripts/` para el análisis exploratorio del dataset crudo. Verificar creación de archivos.
- [x] 3.2 Implementar el script `scripts/explore_dataset.py` analizando los documentos crudos de `movies` y `reviews`, catalogando formatos Extended JSON, tipos inválidos en `runtime`, años negativos, fechas corruptas y valores nulos. Verificar ejecución y generar resumen de anomalías detectadas.
