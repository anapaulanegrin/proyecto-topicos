import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { BSON } from 'mongodb';
import { config } from '../config.js';

const { EJSON } = BSON;
const TOOL_TIMEOUT_MS = 180_000;

const serialize = (value) => EJSON.serialize(value, { relaxed: false });

async function inBatches(items, write) {
  for (let start = 0; start < items.length; start += config.batchSize) {
    await write(items.slice(start, start + config.batchSize));
  }
}

export async function connectMcp() {
  const client = new Client({ name: 'curation-agent', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('./server.js', import.meta.url))],
      // El transporte no hereda todo el entorno; la clave de Gemini no llega al servidor
      env: { ...getDefaultEnvironment(), MONGO_URI: config.mongoUri },
      stderr: 'inherit',
    })
  );

  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args }, undefined, {
      timeout: TOOL_TIMEOUT_MS,
    });
    const text = result.content?.[0]?.text ?? '';
    if (result.isError) {
      throw new Error(`La herramienta MCP ${name} falló: ${text.slice(0, 1000)}`);
    }
    return EJSON.parse(text);
  }

  return {
    async getLifecycle() {
      return (await call('get_lifecycle')).lifecycle;
    },
    setLifecycle(status, curationCompleted, meta = {}) {
      const payload = { status, curationCompleted };
      if (meta.progress !== undefined) payload.progress = meta.progress;
      if (meta.stageDetail !== undefined) payload.stageDetail = meta.stageDetail;
      return call('set_lifecycle', payload);
    },
    async readAll(collection) {
      const docs = [];
      for (;;) {
        const batch = await call('read_raw_batch', {
          collection,
          skip: docs.length,
          limit: config.batchSize,
        });
        docs.push(...batch.docs);
        if (batch.docs.length === 0 || docs.length >= batch.total) return docs;
      }
    },
    resetCleanCollections() {
      return call('reset_clean_collections');
    },
    writeCleanDocs(collection, docs) {
      return inBatches(docs, (batch) =>
        call('write_clean_batch', { collection, docs: serialize(batch) })
      );
    },
    writeAuditDetails(entries) {
      return inBatches(entries, (batch) => call('write_audit_details', { entries: serialize(batch) }));
    },
    writeAuditSummary(summary) {
      return call('write_audit_summary', { summary });
    },
    close() {
      return client.close();
    },
  };
}
