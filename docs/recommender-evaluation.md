# Evaluación del filtrado colaborativo

Generado por `scripts/evaluate_recommender.py`.

- Reseñas con usuario: 58818 (47054 de entrenamiento, 11764 de prueba), 2000 usuarios.
- Películas candidatas (al menos 10 reseñas): 1515.
- Cobertura: películas distintas en el Top-12 de todos los usuarios, sobre las candidatas.
- Jaccard: solapamiento medio del Top-12 entre 20000 pares de usuarios al azar.
- Mínimo razonable: cobertura ≥ 30% y Jaccard ≤ 0.10.

## Grilla (solo sobre el 80 % de entrenamiento, validación cruzada de 5 particiones)

| Factores | Épocas | Reg. | RMSE | MAE | ¿RMSE ≤ baseline? | Distintas | Cobertura | Jaccard |
| ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: |
| – | – | – | 0.8142 | 0.6386 | referencia (media + sesgos) | 14 | 0.9% | 0.968 |
| 100 | 40 | 0.02 | 0.8130 | 0.6254 | **elegida** | 453 | 29.9% | 0.248 |
| 100 | 30 | 0.02 | 0.8152 | 0.6286 | no | 400 | 26.4% | 0.257 |
| 100 | 20 | 0.02 | 0.8209 | 0.6374 | no | 389 | 25.7% | 0.234 |
| 100 | 40 | 0.05 | 0.8097 | 0.6216 | sí | 325 | 21.5% | 0.302 |
| 100 | 20 | 0.05 | 0.8197 | 0.6365 | no | 322 | 21.3% | 0.262 |
| 100 | 30 | 0.05 | 0.8130 | 0.6263 | sí | 305 | 20.1% | 0.299 |
| 50 | 40 | 0.02 | 0.8082 | 0.6192 | sí | 276 | 18.2% | 0.343 |
| 100 | 20 | 0.1 | 0.8183 | 0.6357 | no | 234 | 15.4% | 0.309 |
| 50 | 30 | 0.02 | 0.8109 | 0.6230 | sí | 208 | 13.7% | 0.366 |
| 50 | 20 | 0.02 | 0.8172 | 0.6330 | no | 194 | 12.8% | 0.347 |
| 100 | 30 | 0.1 | 0.8105 | 0.6239 | sí | 192 | 12.7% | 0.363 |
| 100 | 40 | 0.1 | 0.8061 | 0.6177 | sí | 175 | 11.6% | 0.384 |
| 50 | 40 | 0.05 | 0.8059 | 0.6165 | sí | 173 | 11.4% | 0.399 |
| 50 | 20 | 0.05 | 0.8165 | 0.6326 | no | 166 | 11.0% | 0.376 |
| 50 | 30 | 0.05 | 0.8095 | 0.6216 | sí | 155 | 10.2% | 0.409 |
| 50 | 20 | 0.1 | 0.8157 | 0.6324 | no | 119 | 7.9% | 0.427 |
| 20 | 40 | 0.02 | 0.8043 | 0.6138 | sí | 113 | 7.5% | 0.500 |
| 20 | 30 | 0.02 | 0.8076 | 0.6185 | sí | 93 | 6.1% | 0.515 |
| 50 | 30 | 0.1 | 0.8078 | 0.6202 | sí | 91 | 6.0% | 0.478 |
| 20 | 20 | 0.02 | 0.8143 | 0.6293 | no | 89 | 5.9% | 0.479 |
| 50 | 40 | 0.1 | 0.8034 | 0.6139 | sí | 88 | 5.8% | 0.484 |
| 20 | 40 | 0.05 | 0.8029 | 0.6123 | sí | 76 | 5.0% | 0.565 |
| 20 | 20 | 0.05 | 0.8140 | 0.6294 | sí | 70 | 4.6% | 0.511 |
| 20 | 30 | 0.05 | 0.8067 | 0.6179 | sí | 65 | 4.3% | 0.564 |
| 20 | 20 | 0.1 | 0.8137 | 0.6298 | sí | 53 | 3.5% | 0.561 |
| 20 | 40 | 0.1 | 0.8013 | 0.6109 | sí | 49 | 3.2% | 0.661 |
| 20 | 30 | 0.1 | 0.8058 | 0.6174 | sí | 46 | 3.0% | 0.639 |

Elegida: SVD `n_factors=100, n_epochs=40, reg_all=0.02`. NO alcanza el mínimo razonable de variedad.

## Re-ranking del Top-N (validación cruzada sobre el 80 % de entrenamiento)

Puntaje de ranking: `mu + bu + (1 - λ)·bi + pu·qi`. No cambia las predicciones, así que RMSE y MAE no se ven afectados. Cada partición ajusta con 4/5 del entrenamiento.

| λ | Distintas | Cobertura | Jaccard | recall@12 (rating ≥ 4) | Media observada de lo recomendado |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 0.0 | 397 | 26.2% | 0.234 | 1.21% | 4.510 |
| 0.25 | 571 | 37.7% | 0.153 | 1.22% | 4.449 |
| **0.5 (elegida)** | 775 | 51.2% | 0.069 | 1.12% | 4.338 |
| 0.6 | 848 | 56.0% | 0.041 | 1.15% | 4.274 |
| 0.7 | 936 | 61.8% | 0.022 | 1.14% | 4.199 |
| 0.8 | 1125 | 74.3% | 0.012 | 1.12% | 4.109 |
| 0.9 | 1418 | 93.6% | 0.008 | 1.03% | 3.958 |
| 1.0 | 1508 | 99.5% | 0.006 | 0.75% | 3.610 |

## Resultado final sobre el 20 % de prueba (no usado para elegir)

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
