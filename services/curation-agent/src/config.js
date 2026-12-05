export const config = {
  mongoUri: process.env.MONGO_URI || 'mongodb://mongodb:27017/dcic_flix',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672',
  catalogQueue: 'catalog.cleaned',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  maxRetries: 15,
  retryDelayMs: 2000,
  batchSize: 1000,
};
