# DCIC-Flix26

## Curación sin clave de Gemini

Sin `GEMINI_API_KEY`, la curación finaliza igual, pero las reseñas sin una calificación válida quedan fuera de `reviews_clean` (siguen en la colección cruda `reviews`). El agente no vuelve a curar en arranques posteriores: para imputarlas, configurar la clave en `.env` y reinicializar con:

```bash
docker compose down -v
docker compose up --build
```

`down -v` borra los volúmenes de MongoDB y RabbitMQ.

## Motor de recomendaciones

Servicio Python (`services/recommender`, solo en `internal_net`) que precomputa todo en segundo plano; cada pedido HTTP lee estructuras en memoria y hace como mucho una consulta indexada.

| Nivel | Se usa para | Técnica | Por qué |
| :--- | :--- | :--- | :--- |
| Baseline | Usuarios sin historial | Rating ponderado de IMDb, `C` = 6,67 y `m` = percentil 85 de votos | Evita que una película con pocos votos encabece el ranking. 261 películas sin rating o votos quedan fuera. |
| Contenido | «Películas similares» | TF-IDF (uni y bigramas, `min_df=2`) sobre director, reparto, géneros y sinopsis; coseno por bloques, Top-40 y re-ranking `coseno × WR/10` | No necesita reseñas: cubre las 19.155 películas, 7.026 de ellas sin ninguna reseña con usuario. |
| Colaborativo | «Recomendadas para vos» | SVD (`scikit-surprise`) sobre 58.818 reseñas; candidatas con al menos 10 reseñas (1.515) | Aprovecha el historial de los 2.000 usuarios (mínimo 10 reseñas cada uno). |

### Variedad entre usuarios

Con el SVD puro, el sesgo de cada película domina el puntaje y las listas de distintos usuarios se parecen. Por eso se ordena por `mu + bu + 0,5·bi + pu·qi`: se resta la mitad del sesgo de película **solo para ordenar**, sin cambiar las predicciones.

El costo: la media observada de lo recomendado baja de 4,50 a 4,32 estrellas. A cambio, las películas distintas en el Top-12 pasan de 453 a 796 y el solapamiento entre usuarios de 0,248 a 0,070 (medido sobre la partición de prueba).

### Evaluación

Los hiperparámetros y el re-ranking se eligieron con validación cruzada sobre el 80 % de las reseñas; los números siguientes son sobre el 20 % que no intervino en la elección. La grilla completa está en [docs/recommender-evaluation.md](docs/recommender-evaluation.md).

| Modelo | RMSE | MAE |
| :--- | ---: | ---: |
| Media global | 0.8944 | 0.7541 |
| Media global + sesgos (`BaselineOnly`) | 0.8084 | 0.6305 |
| SVD `n_factors=100, n_epochs=40, reg_all=0.02` | 0.8065 | 0.6184 |

| Ranking sobre el 20 % de prueba | Distintas | Cobertura | Jaccard | recall@12 | Media observada |
| :--- | ---: | ---: | ---: | ---: | ---: |
| λ = 0.0 | 453 | 29.9% | 0.248 | 1.16% | 4.503 |
| λ = 0.5 | 796 | 52.5% | 0.070 | 1.21% | 4.319 |

Modelo servido (ajustado con el 100 %, λ = 0.5): 842 películas distintas en el Top-12 (55.6% de las candidatas), Jaccard medio 0.065.

La ventaja sobre «media + sesgos» es pequeña en RMSE (0,2 %) y algo mayor en MAE (1,9 %), y el recall@12 (≈ 1,2 %) apenas supera al azar (≈ 0,8 %): las calificaciones del dataset aportan poca señal personal. El dataset tiene usuarios sintéticos con unas 30 reseñas cada uno (media 29,4; mediana 25), lo que limita la señal colaborativa.

```bash
docker compose run --rm --no-deps -T recommender python - < scripts/evaluate_recommender.py > docs/recommender-evaluation.md
```

### Arranques y votos nuevos

- **Primer arranque:** al terminar la curación construye todo (~10 s), lo guarda en MongoDB (`recs_similar`, `recs_user`, `recs_meta`) y recién entonces marca `READY`.
- **Arranques siguientes:** carga lo guardado sin reentrenar (~2,5 s desde que inicia el contenedor).
- **Votos nuevos:** la película calificada desaparece de las recomendaciones en la consulta siguiente. Cada `RETRAIN_INTERVAL_MIN` minutos (10) se reentrena si hubo reseñas nuevas o modificadas.

### Latencia

Medida dentro de la red interna (`docker compose exec -T recommender python - < scripts/bench_recommender.py`):

| Endpoint | p95 en reposo | p95 durante un reentrenamiento |
| :--- | ---: | ---: |
| Por usuario | 2,1 ms | 50 ms |
| Similares | 1,7 ms | 50 ms |

Durante el reentrenamiento posterior a un voto (~2 s), el p95 es de 50 ms, con picos aislados mayores que pueden superar los 100 ms (máximo observado: 263 ms).

### Limitaciones

- La calidad IMDb solo reordena similares entre películas muy votadas, porque `m` es alto (33.258 votos).
- La construcción completa llega a unos 470 MB de memoria.
- La primera compilación de la imagen tarda varios minutos (`scikit-surprise` se compila).
