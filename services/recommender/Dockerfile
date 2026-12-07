FROM python:3.11-slim AS builder

RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
# scikit-surprise se compila sin aislamiento para usar el mismo numpy que en ejecución
RUN pip install --no-cache-dir numpy==2.4.6 Cython==3.3.2 setuptools==80.9.0 wheel==0.45.1 \
 && pip wheel --no-cache-dir --no-build-isolation --wheel-dir /wheels -r requirements.txt

FROM python:3.11-slim

WORKDIR /app

COPY --from=builder /wheels /wheels
COPY requirements.txt .
RUN pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt \
 && rm -rf /wheels

COPY app ./app

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

CMD ["python", "-m", "app.main"]
