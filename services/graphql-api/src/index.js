import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { config } from './config.js';
import { connectMongo, disconnectMongo, isMongoHealthy } from './db.js';
import { connectRabbitMQ, disconnectRabbitMQ, isRabbitHealthy } from './rabbitmq.js';
import { typeDefs } from './schema.js';
import { resolvers } from './resolvers.js';

async function bootstrap() {
  await Promise.all([connectMongo(), connectRabbitMQ()]);

  const app = express();
  const httpServer = http.createServer(app);

  const apolloServer = new ApolloServer({
    typeDefs,
    resolvers,
    introspection: true,
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      ApolloServerPluginLandingPageLocalDefault({ embed: true }),
    ],
  });

  await apolloServer.start();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    const mongoOk = isMongoHealthy();
    const rabbitOk = isRabbitHealthy();
    const healthy = mongoOk && rabbitOk;

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      dependencies: {
        mongodb: mongoOk ? 'up' : 'down',
        rabbitmq: rabbitOk ? 'up' : 'down',
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/graphql', expressMiddleware(apolloServer));

  await new Promise((resolve) => {
    httpServer.listen({ port: config.port, host: '0.0.0.0' }, resolve);
  });

  console.log(`[graphql-api] Servidor escuchando en http://0.0.0.0:${config.port}/graphql`);

  const shutdown = async (signal) => {
    console.log(`[graphql-api] Señal ${signal} recibida, cerrando servidor...`);
    await apolloServer.stop();
    await Promise.all([disconnectRabbitMQ(), disconnectMongo()]);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('[graphql-api] Error fatal al iniciar:', error);
  process.exit(1);
});
