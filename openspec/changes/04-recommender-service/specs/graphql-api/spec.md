## MODIFIED Requirements

### Requirement: Delegación de Recomendaciones según Ciclo de Vida
El API Gateway SHALL devolver arreglos vacíos en `Query.recommendedMovies` y `MovieDetail.similarMovies` mientras `systemStatus.status` sea distinto de `READY`. Cuando el estado sea `READY`, SHALL delegar las consultas vía HTTP al servicio interno `recommender`, interpretando únicamente la respuesta `{ movie_ids, strategy }`, solicitando como máximo 30 resultados, y SHALL resolver los documentos completos desde `movies_clean` respetando el orden recibido.

#### Scenario: Recomendaciones bloqueadas en Cold Start
- **WHEN** el estado del sistema es distinto de `READY` y se consulta `Query.recommendedMovies` o `MovieDetail.similarMovies`
- **THEN** el API Gateway retorna `[]` sin intentar contactar al motor de recomendaciones.

#### Scenario: Delegación en estado READY con degradación controlada
- **WHEN** el estado del sistema es `READY` y el servicio `recommender` no está disponible o excede el tiempo de espera
- **THEN** el API Gateway maneja el fallo de forma controlada sin caer el proceso ni romper el resto de la consulta de la película.

#### Scenario: Resolución de la respuesta del recomendador
- **WHEN** el estado es `READY` y el recomendador responde una lista de `movie_ids`
- **THEN** el API Gateway devuelve esas películas en el mismo orden, omitiendo las que no existan en `movies_clean`.

#### Scenario: Límite mayor al máximo
- **WHEN** un cliente pide más de 30 recomendaciones
- **THEN** el API Gateway solicita 30 al recomendador.
