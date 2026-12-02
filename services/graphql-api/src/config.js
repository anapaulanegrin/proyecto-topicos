export const config = {
  port: Number(process.env.GRAPHQL_PORT || process.env.PORT || 4000),
  mongoUri: process.env.MONGO_URI || 'mongodb://mongodb:27017/dcic_flix',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672',
  interactionsQueue: 'user.interactions',
  recommenderUrl: process.env.RECOMMENDER_URL || 'http://recommender:8000',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};
