#!/bin/bash
set -e
echo "========================================="
echo "Inicializando Base de Datos dcic_flix"
echo "========================================="

DB_NAME="${MONGO_INITDB_DATABASE:-dcic_flix}"

# Importar coleccion movies
if [ -f "/docker-entrypoint-initdb.d/movies.json" ]; then
    echo "Importando coleccion movies desde /docker-entrypoint-initdb.d/movies.json..."
    mongoimport --db "$DB_NAME" --collection movies --file "/docker-entrypoint-initdb.d/movies.json"
elif [ -f "/docker-entrypoint-initdb.d/movies.json/movies.json" ]; then
    echo "Importando coleccion movies desde /docker-entrypoint-initdb.d/movies.json/movies.json..."
    mongoimport --db "$DB_NAME" --collection movies --file "/docker-entrypoint-initdb.d/movies.json/movies.json"
elif [ -f "/docker-entrypoint-initdb.d/movies.json.gz" ]; then
    echo "Importando coleccion movies desde /docker-entrypoint-initdb.d/movies.json.gz..."
    gunzip -c "/docker-entrypoint-initdb.d/movies.json.gz" | mongoimport --db "$DB_NAME" --collection movies
else
    echo "ERROR: No se encontro el archivo de movies" >&2
    exit 1
fi

# Importar coleccion reviews
if [ -f "/docker-entrypoint-initdb.d/reviews.json" ]; then
    echo "Importando coleccion reviews desde /docker-entrypoint-initdb.d/reviews.json..."
    mongoimport --db "$DB_NAME" --collection reviews --file "/docker-entrypoint-initdb.d/reviews.json"
elif [ -f "/docker-entrypoint-initdb.d/reviews.json/reviews.json" ]; then
    echo "Importando coleccion reviews desde /docker-entrypoint-initdb.d/reviews.json/reviews.json..."
    mongoimport --db "$DB_NAME" --collection reviews --file "/docker-entrypoint-initdb.d/reviews.json/reviews.json"
elif [ -f "/docker-entrypoint-initdb.d/reviews.json.gz" ]; then
    echo "Importando coleccion reviews desde /docker-entrypoint-initdb.d/reviews.json.gz..."
    gunzip -c "/docker-entrypoint-initdb.d/reviews.json.gz" | mongoimport --db "$DB_NAME" --collection reviews
else
    echo "ERROR: No se encontro el archivo de reviews" >&2
    exit 1
fi

echo "Creando indices iniciales y estado de ciclo de vida..."
mongosh "$DB_NAME" --eval '
    db.movies.createIndex({ title: 1 });
    db.movies.createIndex({ year: 1 });
    db.reviews.createIndex({ movie_id: 1 });
    db.reviews.createIndex({ user_id: 1 });
    db.reviews.createIndex({ movie_id: 1, user_id: 1 });
    db.system_state.updateOne(
        { _id: "lifecycle" },
        {
            $setOnInsert: {
                status: "INITIALIZING",
                curationCompleted: false,
                progress: 0,
                stageDetail: "Inicializando base de datos y preparando curación...",
                updatedAt: new Date()
            }
        },
        { upsert: true }
    );
'

echo "Inicializacion completada con exito en base de datos $DB_NAME."
