import mongoose from 'mongoose';
import { config } from './config.js';

const MAX_RETRIES = 15;
const RETRY_DELAY_MS = 2000;

export async function connectMongo() {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      await mongoose.connect(config.mongoUri, {
        serverSelectionTimeoutMS: 5000,
      });
      console.log('[graphql-api] Conectado a MongoDB');
      return;
    } catch (error) {
      console.warn(
        `[graphql-api] Intento ${attempt}/${MAX_RETRIES} de conexión a MongoDB falló: ${error.message}`
      );
      if (attempt === MAX_RETRIES) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

export function isMongoHealthy() {
  return mongoose.connection.readyState === 1;
}

export async function disconnectMongo() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function getCollection(name) {
  if (!mongoose.connection.db) {
    throw new Error('La conexión a MongoDB no está inicializada');
  }
  return mongoose.connection.db.collection(name);
}

export async function getSystemStatus() {
  const doc = await getCollection('system_state').findOne({ _id: 'lifecycle' });
  if (!doc) {
    return {
      status: 'INITIALIZING',
      curationCompleted: false,
      progress: null,
      stageDetail: null,
    };
  }
  const validStatuses = new Set(['INITIALIZING', 'CLEANING', 'INDEXING', 'READY']);
  const status = validStatuses.has(doc.status) ? doc.status : 'INITIALIZING';
  const rawProgress = Number(doc.progress);
  const progress =
    Number.isFinite(rawProgress) && rawProgress >= 0 && rawProgress <= 100
      ? Math.round(rawProgress)
      : null;
  const stageDetail =
    typeof doc.stageDetail === 'string' && doc.stageDetail.trim() ? doc.stageDetail.trim() : null;
  return {
    status,
    curationCompleted: Boolean(doc.curationCompleted),
    progress,
    stageDetail,
  };
}

export function toObjectId(id) {
  if (!id) return null;
  if (id instanceof mongoose.Types.ObjectId) return id;
  if (typeof id === 'string' && mongoose.Types.ObjectId.isValid(id)) {
    return new mongoose.Types.ObjectId(id);
  }
  return null;
}
