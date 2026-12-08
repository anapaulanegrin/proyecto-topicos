import amqp from 'amqplib';
import { config } from './config.js';

let connection = null;
let channel = null;
let reconnecting = false;
let shuttingDown = false;

const MAX_RETRIES = 15;
const RETRY_DELAY_MS = 2000;

async function setupChannel(conn) {
  const ch = await conn.createConfirmChannel();
  await ch.assertQueue(config.interactionsQueue, { durable: true });
  ch.on('error', (err) => {
    console.error('[graphql-api] Error en canal RabbitMQ:', err.message);
  });
  ch.on('close', () => {
    channel = null;
  });
  return ch;
}

function scheduleReconnect() {
  if (reconnecting) return;
  reconnecting = true;
  setTimeout(async () => {
    reconnecting = false;
    try {
      await connectRabbitMQ();
    } catch (err) {
      console.error('[graphql-api] Reconexión a RabbitMQ falló:', err.message);
      scheduleReconnect();
    }
  }, RETRY_DELAY_MS);
}

export async function connectRabbitMQ() {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const conn = await amqp.connect(config.rabbitmqUrl);
      conn.on('error', (err) => {
        console.error('[graphql-api] Error en conexión RabbitMQ:', err.message);
      });
      conn.on('close', () => {
        connection = null;
        channel = null;
        if (!shuttingDown) {
          console.warn('[graphql-api] Conexión RabbitMQ cerrada; programando reconexión...');
          scheduleReconnect();
        }
      });

      const ch = await setupChannel(conn);
      connection = conn;
      channel = ch;
      console.log(`[graphql-api] Conectado a RabbitMQ (cola durable: ${config.interactionsQueue})`);
      return;
    } catch (error) {
      console.warn(
        `[graphql-api] Intento ${attempt}/${MAX_RETRIES} de conexión a RabbitMQ falló: ${error.message}`
      );
      if (attempt === MAX_RETRIES) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

export function isRabbitHealthy() {
  return Boolean(connection && channel);
}

export async function publishInteraction(payload) {
  if (!channel) {
    throw new Error('El canal de RabbitMQ no está disponible en este momento');
  }

  const buffer = Buffer.from(JSON.stringify(payload), 'utf-8');
  const sent = channel.sendToQueue(config.interactionsQueue, buffer, {
    persistent: true,
    contentType: 'application/json',
  });

  if (!sent) {
    await new Promise((resolve) => channel.once('drain', resolve));
  }
  await channel.waitForConfirms();
}

export async function disconnectRabbitMQ() {
  shuttingDown = true;
  try {
    if (channel) await channel.close();
    if (connection) await connection.close();
  } catch {
    // ignorar errores durante apagado ordenado
  } finally {
    channel = null;
    connection = null;
  }
}
