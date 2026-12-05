import amqp from 'amqplib';
import { config } from './config.js';

async function openLink() {
  const connection = await amqp.connect(config.rabbitmqUrl);
  connection.on('error', (error) => {
    console.error('[curation-agent] Error en conexión RabbitMQ:', error.message);
  });
  const channel = await connection.createConfirmChannel();
  channel.on('error', (error) => {
    console.error('[curation-agent] Error en canal RabbitMQ:', error.message);
  });
  await channel.assertQueue(config.catalogQueue, { durable: true });
  return { connection, channel };
}

async function withRetries(description, action) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      console.warn(
        `[curation-agent] Intento ${attempt}/${config.maxRetries} de ${description} falló: ${error.message}`
      );
      if (attempt >= config.maxRetries) throw error;
      await new Promise((resolve) => setTimeout(resolve, config.retryDelayMs));
    }
  }
}

// Conecta y asegura la cola antes de devolver, para marcar el estado solo con RabbitMQ disponible
export async function createCatalogPublisher() {
  let link = await withRetries('conexión a RabbitMQ', openLink);

  return {
    async publishCatalogCleaned() {
      await withRetries('publicación en RabbitMQ', async () => {
        link ??= await openLink();
        try {
          const payload = { event: 'CATALOG_CLEANED', timestamp: new Date().toISOString() };
          link.channel.sendToQueue(config.catalogQueue, Buffer.from(JSON.stringify(payload)), {
            persistent: true,
            contentType: 'application/json',
          });
          await link.channel.waitForConfirms();
        } catch (error) {
          await link.connection.close().catch(() => {});
          link = null;
          throw error;
        }
      });
      console.log(`[curation-agent] Evento CATALOG_CLEANED publicado en "${config.catalogQueue}"`);
    },
    async close() {
      await link?.connection.close();
    },
  };
}
