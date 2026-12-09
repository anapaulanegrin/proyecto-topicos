// Servidor MCP interno (stdio). Único módulo que accede a MongoDB.
// stdout es el canal del protocolo: los logs van a stderr.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { BSON, MongoClient, ObjectId } from 'mongodb';
import { z } from 'zod';
import { AUDIT_CATEGORIES, METRIC_KEYS } from '../audit.js';
import { config } from '../config.js';

const { EJSON } = BSON;
const CLEAN_COLLECTIONS = ['movies_clean', 'reviews_clean', 'audit_logs', 'audit_details'];

const objectId = z.instanceof(ObjectId);
const count = z.number().int().nonnegative();

const documentSchemas = {
  movies_clean: z
    .object({
      _id: objectId,
      title: z.string(),
      year: z.number().int().nullable(),
      runtime: z.number().int().positive().nullable(),
      genres: z.array(z.string()),
      imdb: z
        .object({ rating: z.number().min(0).max(10).nullable(), votes: count.nullable() })
        .passthrough()
        .optional(),
      communityStats: z.object({ avgRating: z.number().nullable(), reviewCount: count }),
    })
    .passthrough(),
  reviews_clean: z
    .object({
      _id: objectId,
      movie_id: objectId,
      user_id: z.string(),
      user_name: z.string(),
      user_email: z.string(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().min(1),
      date: z.date().nullable(),
      source: z.enum(['SEED', 'LLM_IMPUTED']),
    })
    .strict(),
};

const auditEntrySchema = z.object({
  entityType: z.enum(['MOVIE', 'REVIEW']),
  entityId: z.string().min(1),
  category: z.enum(AUDIT_CATEGORIES),
  before: z.unknown(),
  after: z.unknown(),
  justification: z.string(),
});

const summarySchema = z.object({
  moviesInitial: count,
  moviesFinal: count,
  reviewsInitial: count,
  reviewsFinal: count,
  metrics: z.object(Object.fromEntries(METRIC_KEYS.map((key) => [key, count]))).strict(),
  extra: z.record(z.unknown()),
});

const documentBatch = z.array(z.record(z.unknown())).min(1).max(config.batchSize);

let client = null;

async function getDb() {
  if (client) return client.db();
  for (let attempt = 1; ; attempt += 1) {
    const candidate = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
    try {
      await candidate.connect();
      client = candidate;
      console.error('[curation-agent:mcp] Conectado a MongoDB');
      return client.db();
    } catch (error) {
      await candidate.close();
      console.error(
        `[curation-agent:mcp] Intento ${attempt}/${config.maxRetries} de conexión falló: ${error.message}`
      );
      if (attempt >= config.maxRetries) throw error;
      await new Promise((resolve) => setTimeout(resolve, config.retryDelayMs));
    }
  }
}

async function createIndexes(db) {
  await db.collection('movies_clean').createIndexes([
    { key: { title: 1 } },
    { key: { year: 1 } },
    { key: { genres: 1 } },
    { key: { 'imdb.votes': -1 } },
    { key: { 'imdb.rating': -1 } },
  ]);
  await db.collection('reviews_clean').createIndexes([
    { key: { movie_id: 1, date: -1 } },
    { key: { user_id: 1, date: -1 } },
    // Parcial: las reseñas anónimas (user_id vacío) pueden repetir película
    {
      key: { user_id: 1, movie_id: 1 },
      unique: true,
      partialFilterExpression: { user_id: { $type: 'string', $gt: '' } },
    },
  ]);
  await db.collection('audit_details').createIndex({ category: 1, _id: -1 });
}

const server = new McpServer({ name: 'curation-mongo', version: '1.0.0' });

function registerTool(name, description, inputSchema, handler) {
  server.registerTool(name, { description, inputSchema }, async (args) => {
    const result = await handler(await getDb(), args);
    return { content: [{ type: 'text', text: EJSON.stringify(result, { relaxed: false }) }] };
  });
}

registerTool('get_lifecycle', 'Lee el documento de ciclo de vida', {}, async (db) => ({
  lifecycle: await db.collection('system_state').findOne({ _id: 'lifecycle' }),
}));

registerTool(
  'set_lifecycle',
  'Actualiza el estado del ciclo de vida',
  {
    status: z.enum(['CLEANING', 'INDEXING']),
    curationCompleted: z.boolean(),
    progress: z.number().int().min(0).max(100).nullable().optional(),
    stageDetail: z.string().max(200).nullable().optional(),
  },
  async (db, { status, curationCompleted, progress, stageDetail }) => {
    const update = { status, curationCompleted, updatedAt: new Date() };
    if (progress !== undefined) update.progress = progress;
    if (stageDetail !== undefined) update.stageDetail = stageDetail;
    await db
      .collection('system_state')
      .updateOne({ _id: 'lifecycle' }, { $set: update }, { upsert: true });
    return { ok: true };
  }
);

registerTool(
  'read_raw_batch',
  'Lee un lote de una colección cruda ordenado por _id',
  {
    collection: z.enum(['movies', 'reviews']),
    skip: count,
    limit: z.number().int().min(1).max(config.batchSize),
  },
  async (db, { collection, skip, limit }) => {
    const source = db.collection(collection);
    const [docs, total] = await Promise.all([
      source.find().sort({ _id: 1 }).skip(skip).limit(limit).toArray(),
      source.countDocuments(),
    ]);
    return { docs, total };
  }
);

registerTool(
  'reset_clean_collections',
  'Elimina las colecciones derivadas y recrea sus índices',
  {},
  async (db) => {
    for (const name of CLEAN_COLLECTIONS) {
      await db.collection(name).drop();
    }
    await createIndexes(db);
    return { ok: true };
  }
);

registerTool(
  'write_clean_batch',
  'Inserta un lote en una colección curada',
  { collection: z.enum(['movies_clean', 'reviews_clean']), docs: documentBatch },
  async (db, { collection, docs }) => {
    const parsed = z
      .array(documentSchemas[collection])
      .parse(EJSON.deserialize(docs, { relaxed: true }));
    const { insertedCount } = await db.collection(collection).insertMany(parsed);
    return { insertedCount };
  }
);

registerTool(
  'write_audit_details',
  'Inserta un lote de detalles de auditoría',
  { entries: documentBatch },
  async (db, { entries }) => {
    const createdAt = new Date();
    const parsed = z.array(auditEntrySchema).parse(EJSON.deserialize(entries, { relaxed: true }));
    const { insertedCount } = await db
      .collection('audit_details')
      .insertMany(parsed.map((entry) => ({ ...entry, createdAt })));
    return { insertedCount };
  }
);

registerTool(
  'write_audit_summary',
  'Guarda el resumen de auditoría',
  { summary: z.record(z.unknown()) },
  async (db, { summary }) => {
    const parsed = summarySchema.parse(summary);
    await db
      .collection('audit_logs')
      .replaceOne({ _id: 'summary' }, { ...parsed, completedAt: new Date() }, { upsert: true });
    return { ok: true };
  }
);

process.stdin.on('end', async () => {
  await client?.close();
  process.exit(0);
});

await server.connect(new StdioServerTransport());
