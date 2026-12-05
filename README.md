# DCIC-Flix26

## Curación sin clave de Gemini

Sin `GEMINI_API_KEY`, la curación finaliza igual, pero las reseñas sin una calificación válida quedan fuera de `reviews_clean` (siguen en la colección cruda `reviews`). El agente no vuelve a curar en arranques posteriores: para imputarlas, configurar la clave en `.env` y reinicializar con:

```bash
docker compose down -v
docker compose up --build
```

`down -v` borra los volúmenes de MongoDB y RabbitMQ.
