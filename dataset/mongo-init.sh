#!/bin/bash
set -e
echo "========================================="
echo "Inicializando Base de Datos dcic_flix"
echo "========================================="

DB_NAME="${MONGO_INITDB_DATABASE:-dcic_flix}"

# Localizar archivo movies.json
MOVIES_FILE=""
if [ -f "/docker-entrypoint-initdb.d/movies.json" ]; then
    MOVIES_FILE="/docker-entrypoint-initdb.d/movies.json"
elif [ -f "/docker-entrypoint-initdb.d/movies.json/movies.json" ]; then
    MOVIES_FILE="/docker-entrypoint-initdb.d/movies.json/movies.json"
elif [ -f "/docker-entrypoint-initdb.d/movies.json.gz" ]; then
    gunzip -k -f /docker-entrypoint-initdb.d/movies.json.gz
    MOVIES_FILE="/docker-entrypoint-initdb.d/movies.json"
fi

# Localizar archivo reviews.json
REVIEWS_FILE=""
if [ -f "/docker-entrypoint-initdb.d/reviews.json" ]; then
    REVIEWS_FILE="/docker-entrypoint-initdb.d/reviews.json"
elif [ -f "/docker-entrypoint-initdb.d/reviews.json/reviews.json" ]; then
    REVIEWS_FILE="/docker-entrypoint-initdb.d/reviews.json/reviews.json"
elif [ -f "/docker-entrypoint-initdb.d/reviews.json.gz" ]; then
    gunzip -k -f /docker-entrypoint-initdb.d/reviews.json.gz
    REVIEWS_FILE="/docker-entrypoint-initdb.d/reviews.json"
fi

if [ -n "$MOVIES_FILE" ]; then
    echo "Importando coleccion movies desde $MOVIES_FILE..."
    mongoimport --db "$DB_NAME" --collection movies --file "$MOVIES_FILE"
else
    echo "ALERTA: No se encontro el archivo de movies"
fi

if [ -n "$REVIEWS_FILE" ]; then
    echo "Importando coleccion reviews desde $REVIEWS_FILE..."
    mongoimport --db "$DB_NAME" --collection reviews --file "$REVIEWS_FILE"
else
    echo "ALERTA: No se encontro el archivo de reviews"
fi

echo "Creando indices iniciales..."
mongosh "$DB_NAME" --eval '
    db.movies.createIndex({ title: 1 });
    db.movies.createIndex({ year: 1 });
    db.reviews.createIndex({ movie_id: 1 });
    db.reviews.createIndex({ user_id: 1 });
    db.reviews.createIndex({ movie_id: 1, user_id: 1 });
'

echo "Inicializacion completada con exito en base de datos $DB_NAME."
