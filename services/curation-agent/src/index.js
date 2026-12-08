import { config } from './config.js';
import { createGeminiGenerator } from './llm.js';
import { connectMcp } from './mcp/client.js';
import { curate } from './pipeline.js';
import { createCatalogPublisher } from './rabbitmq.js';

const log = (message) => console.log(`[curation-agent] ${message}`);

async function publishAndClose(publisher) {
  try {
    await publisher.publishCatalogCleaned();
  } finally {
    await publisher.close();
  }
}

async function runCuration(mcp) {
  const rawMovies = await mcp.readAll('movies');
  const rawReviews = await mcp.readAll('reviews');
  if (rawMovies.length === 0 || rawReviews.length === 0) {
    throw new Error(
      `El dataset semilla está incompleto (movies=${rawMovies.length}, reviews=${rawReviews.length})`
    );
  }
  log(`Crudas leídas: ${rawMovies.length} películas y ${rawReviews.length} reseñas`);

  await mcp.setLifecycle('CLEANING', false, {
    progress: 5,
    stageDetail: 'Limpiando y organizando el catálogo de películas...',
  });
  await mcp.resetCleanCollections();

  const reportProgress = async (progress, stageDetail) => {
    try {
      await mcp.setLifecycle('CLEANING', false, { progress, stageDetail });
    } catch {
      // Un fallo al reportar progreso visual no debe interrumpir la curación.
    }
  };

  const hasKey = Boolean(config.geminiApiKey);
  const generateBatch = hasKey
    ? createGeminiGenerator(config.geminiApiKey, config.geminiModel)
    : null;
  const { movies, reviews, auditEntries, summary } = await curate(
    rawMovies,
    rawReviews,
    generateBatch,
    {
      enabled: hasKey,
      model: config.geminiModel,
    },
    { onProgress: reportProgress }
  );

  log(`Escribiendo ${reviews.length} reseñas, ${movies.length} películas y ${auditEntries.length} detalles`);
  await reportProgress(92, 'Guardando el catálogo curado...');
  await mcp.writeCleanDocs('reviews_clean', reviews);
  await mcp.writeCleanDocs('movies_clean', movies);
  await mcp.writeAuditDetails(auditEntries);
  await mcp.writeAuditSummary(summary);

  const publisher = await createCatalogPublisher();
  await mcp.setLifecycle('INDEXING', true, {
    progress: 95,
    stageDetail: 'Catálogo curado · Generando recomendaciones personalizadas...',
  });
  await publishAndClose(publisher);

  log(`Curación completada: ${summary.moviesFinal} películas y ${summary.reviewsFinal} reseñas curadas`);
  const withoutKey = summary.extra.ratingsUnresolvedByReason.NO_API_KEY;
  if (withoutKey) {
    log(`${withoutKey} reseñas sin rating por falta de GEMINI_API_KEY; para imputarlas: docker compose down -v`);
  }
}

async function main() {
  const mcp = await connectMcp();
  try {
    const lifecycle = await mcp.getLifecycle();
    if (!lifecycle?.curationCompleted) {
      await runCuration(mcp);
    } else if (lifecycle.status === 'INDEXING') {
      log('Warm start: catálogo ya curado y en INDEXING; se republica catalog.cleaned');
      await publishAndClose(await createCatalogPublisher());
    } else {
      log(`Warm start: catálogo ya curado (estado ${lifecycle.status}); nada que hacer`);
    }
  } finally {
    await mcp.close();
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    log(`Señal ${signal} recibida, abortando`);
    process.exit(1);
  });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('[curation-agent] Error fatal:', error);
    process.exit(1);
  });
