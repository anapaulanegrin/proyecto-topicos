import amqp from 'amqplib';
import mongoose from 'mongoose';
import { PermanentMessageError, processInteraction } from './processor.js';

const MONGO_URI = process.env.MONGO_URI || 'mongodb://mongodb:27017/dcic_flix';
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672';
const QUEUE_NAME = 'user.interactions';
const PREFETCH_COUNT = 10;
const MAX_RETRIES = 15;
const RETRY_DELAY_MS = 2000;

let rabbitConnection = null;
let rabbitChannel = null;
let shuttingDown = false;

function safeNack(channel, msg, requeue) {
  try {
    channel.nack(msg, false, requeue);
  } catch (err) {
    console.warn('[ingestion-worker] No se pudo emitir nack (canal cerrado):', err.message);
  }
}

async function connectMongo() {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
      console.log('[ingestion-worker] Conectado a MongoDB');
      return;
    } catch (error) {
      console.warn(
        `[ingestion-worker] Intento ${attempt}/${MAX_RETRIES} de conexión a MongoDB falló: ${error.message}`
      );
      if (attempt === MAX_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

async function startConsumer() {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const conn = await amqp.connect(RABBITMQ_URL);
      conn.on('error', (err) => {
        console.error('[ingestion-worker] Error en conexión RabbitMQ:', err.message);
      });
      conn.on('close', () => {
        rabbitConnection = null;
        rabbitChannel = null;
        if (!shuttingDown) {
          console.warn('[ingestion-worker] Conexión RabbitMQ cerrada; reconectando...');
          setTimeout(() => {
            startConsumer().catch((err) => {
              console.error('[ingestion-worker] Fallo al reconectar a RabbitMQ:', err.message);
              process.exit(1);
            });
          }, RETRY_DELAY_MS);
        }
      });

      const channel = await conn.createChannel();
      await channel.assertQueue(QUEUE_NAME, { durable: true });
      await channel.prefetch(PREFETCH_COUNT);

      rabbitConnection = conn;
      rabbitChannel = channel;

      console.log(
        `[ingestion-worker] Escuchando cola durable "${QUEUE_NAME}" (prefetch: ${PREFETCH_COUNT})`
      );

      await channel.consume(
        QUEUE_NAME,
        async (msg) => {
          if (!msg) return;

          let payload;
          try {
            payload = JSON.parse(msg.content.toString('utf-8'));
          } catch (parseError) {
            console.error(
              '[ingestion-worker] Mensaje JSON inválido descartado:',
              parseError.message
            );
            safeNack(channel, msg, false);
            return;
          }

          try {
            const result = await processInteraction(payload);
            // Confirmación manual únicamente después de confirmar la escritura en MongoDB
            channel.ack(msg);
            console.log(
              `[ingestion-worker] Evento ${result.eventId} persistido (movie=${result.movieId}, user=${result.userId}, avg=${result.communityStats.avgRating}, count=${result.communityStats.reviewCount})`
            );
          } catch (error) {
            if (error instanceof PermanentMessageError) {
              console.error('[ingestion-worker] Error permanente (sin requeue):', error.message);
              safeNack(channel, msg, false);
            } else {
              console.error(
                '[ingestion-worker] Error transitorio al persistir (requeue=true):',
                error.message
              );
              await new Promise((resolve) => setTimeout(resolve, 1000));
              safeNack(channel, msg, true);
            }
          }
        },
        { noAck: false }
      );

      return;
    } catch (error) {
      console.warn(
        `[ingestion-worker] Intento ${attempt}/${MAX_RETRIES} de conexión a RabbitMQ falló: ${error.message}`
      );
      if (attempt === MAX_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

async function bootstrap() {
  await connectMongo();
  await startConsumer();

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[ingestion-worker] Señal ${signal} recibida, cerrando worker...`);
    try {
      if (rabbitChannel) await rabbitChannel.close();
      if (rabbitConnection) await rabbitConnection.close();
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    } catch {
      // ignorar errores durante apagado ordenado
    }
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('[ingestion-worker] Error fatal al iniciar:', error);
  process.exit(1);
});
