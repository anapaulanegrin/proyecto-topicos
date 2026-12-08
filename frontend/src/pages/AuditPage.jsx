import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@apollo/client';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Filter,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { GET_AUDIT_DETAILS, GET_AUDIT_SUMMARY } from '../graphql/queries.js';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';
import Pagination from '../components/Pagination.jsx';

const AUDIT_CATEGORIES = [
  'MOVIE_DEDUP',
  'YEAR_RUNTIME',
  'GENRES',
  'IMDB_TITLE',
  'SPAM_REVIEW',
  'DATE',
  'ORPHAN_REVIEW',
  'USER_ANONYMIZED',
  'DUPLICATE_VOTE',
  'RATING_CAST',
  'RATING_LLM',
  'RATING_UNRESOLVED',
];

const METRIC_ITEMS = [
  { key: 'moviesDeduplicated', label: 'Películas deduplicadas' },
  { key: 'yearsNormalized', label: 'Años normalizados' },
  { key: 'runtimesFixed', label: 'Duraciones corregidas' },
  { key: 'genresNormalized', label: 'Géneros normalizados' },
  { key: 'imdbRatingsFixed', label: 'Ratings IMDb ajustados' },
  { key: 'titlesTrimmed', label: 'Títulos limpiados' },
  { key: 'spamReviewsPurged', label: 'Comentarios spam purgados' },
  { key: 'datesNormalized', label: 'Fechas normalizadas' },
  { key: 'orphanReviewsRemoved', label: 'Reseñas huérfanas eliminadas' },
  { key: 'duplicateVotesResolved', label: 'Colisiones de votos resueltas' },
  { key: 'ratingsImputedByLlm', label: 'Ratings inferidos por Gemini LLM', highlightLlm: true },
];

const DETAILS_PER_PAGE = 25;

function formatDateTime(iso) {
  if (!iso) return 'Pendiente';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(parsed);
}

function getCategoryBadgeClass(category) {
  if (category === 'RATING_LLM') {
    return 'border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[#C4B5FD]';
  }
  if (category === 'SPAM_REVIEW' || category === 'ORPHAN_REVIEW' || category === 'RATING_UNRESOLVED') {
    return 'border-[#E50914]/40 bg-[#E50914]/15 text-[#FCA5A5]';
  }
  if (category === 'MOVIE_DEDUP' || category === 'DUPLICATE_VOTE') {
    return 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FDE68A]';
  }
  return 'border-[#262C3A] bg-[#1E2433] text-[#CBD5E1]';
}

export default function AuditPage() {
  const { status, isReady } = useSystemStatus();
  const [selectedCategory, setSelectedCategory] = useState('');
  const [page, setPage] = useState(1);

  const {
    data: summaryData,
    loading: summaryLoading,
    error: summaryError,
    refetch: refetchSummary,
  } = useQuery(GET_AUDIT_SUMMARY, {
    fetchPolicy: 'cache-and-network',
  });

  const {
    data: detailsData,
    loading: detailsLoading,
    error: detailsError,
    refetch: refetchDetails,
  } = useQuery(GET_AUDIT_DETAILS, {
    variables: {
      category: selectedCategory || undefined,
      page,
      limit: DETAILS_PER_PAGE,
    },
    fetchPolicy: 'cache-and-network',
  });

  const summary = summaryData?.auditSummary;
  const metrics = summary?.metrics;
  const detailsPage = detailsData?.auditDetails;
  const items = detailsPage?.items ?? [];
  const totalDetails = detailsPage?.total ?? 0;
  const totalPages = detailsPage?.totalPages ?? 1;

  const totalAnomalies = useMemo(() => {
    if (!metrics) return 0;
    return METRIC_ITEMS.reduce((acc, item) => acc + (Number(metrics[item.key]) || 0), 0);
  }, [metrics]);

  function handleCategoryChange(nextCategory) {
    setSelectedCategory(nextCategory);
    setPage(1);
  }

  function handleRefresh() {
    refetchSummary().catch(() => {});
    refetchDetails().catch(() => {});
  }

  const startIdx = totalDetails === 0 ? 0 : (page - 1) * DETAILS_PER_PAGE + 1;
  const endIdx = Math.min(page * DETAILS_PER_PAGE, totalDetails);

  return (
    <div className="min-h-screen bg-[#0B0D12] pb-20 text-[#F8FAFC]">
      <header className="border-b border-[#262C3A] bg-[#0B0D12]/95">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#94A3B8]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#E50914]" />
              <span>Ruta Interna de Evaluación · /audit</span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-3xl">
              Auditoría de Curación de Datos<span className="text-[#E50914]">.</span>
            </h1>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Última curación completada:{' '}
              <span className="font-mono text-[#CBD5E1]">
                {formatDateTime(summary?.completedAt)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 font-mono text-xs font-semibold ${
                isReady
                  ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981]'
                  : 'border-[#F59E0B]/50 bg-[#292011] text-[#F59E0B]'
              }`}
            >
              {isReady ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              )}
              {status}
            </span>

            <button
              type="button"
              onClick={handleRefresh}
              className="inline-flex items-center gap-2 rounded-lg border border-[#262C3A] bg-[#151922] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2433] hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>

            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-lg bg-[#E50914] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#F6121D]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al catálogo
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-10 px-4 pt-8 sm:px-6 lg:px-8">
        <section aria-label="Métricas macro de curación">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#F8FAFC]">Métricas Macro</h2>
            <span className="font-mono text-xs text-[#64748B]">audit_logs.summary</span>
          </div>

          {summaryError ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#E50914]/40 bg-[#E50914]/10 p-4 text-sm text-[#FCA5A5]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Error al cargar resumen de auditoría: {summaryError.message}</span>
            </div>
          ) : null}

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#262C3A] bg-[#151922] p-5">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span>Películas (Inicial → Final)</span>
                <Database className="h-4 w-4 text-[#64748B]" />
              </div>
              <div className="mt-3 flex items-baseline gap-2 font-mono">
                <span className="text-2xl font-bold text-[#F8FAFC]">
                  {summaryLoading && !summary
                    ? '—'
                    : (summary?.moviesFinal ?? 0).toLocaleString('es-AR')}
                </span>
                <span className="text-xs text-[#64748B]">
                  de {(summary?.moviesInitial ?? 0).toLocaleString('es-AR')}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#262C3A] bg-[#151922] p-5">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span>Reseñas (Inicial → Final)</span>
                <Database className="h-4 w-4 text-[#64748B]" />
              </div>
              <div className="mt-3 flex items-baseline gap-2 font-mono">
                <span className="text-2xl font-bold text-[#F8FAFC]">
                  {summaryLoading && !summary
                    ? '—'
                    : (summary?.reviewsFinal ?? 0).toLocaleString('es-AR')}
                </span>
                <span className="text-xs text-[#64748B]">
                  de {(summary?.reviewsInitial ?? 0).toLocaleString('es-AR')}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#8B5CF6]/40 bg-[#171525] p-5">
              <div className="flex items-center justify-between text-xs text-[#C4B5FD]">
                <span>Imputaciones Gemini LLM</span>
                <Sparkles className="h-4 w-4 text-[#8B5CF6]" />
              </div>
              <div className="mt-3 flex items-baseline gap-2 font-mono">
                <span className="text-2xl font-bold text-[#F8FAFC]">
                  {summaryLoading && !summary
                    ? '—'
                    : (metrics?.ratingsImputedByLlm ?? 0).toLocaleString('es-AR')}
                </span>
                <span className="text-xs text-[#A78BFA]">ratings inferidos</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#10B981]/35 bg-[#121D1B] p-5">
              <div className="flex items-center justify-between text-xs text-[#A7F3D0]">
                <span>Acciones de saneamiento</span>
                <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
              </div>
              <div className="mt-3 flex items-baseline gap-2 font-mono">
                <span className="text-2xl font-bold text-[#F8FAFC]">
                  {summaryLoading && !summary
                    ? '—'
                    : totalAnomalies.toLocaleString('es-AR')}
                </span>
                <span className="text-xs text-[#6EE7B7]">anomalías resueltas</span>
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {METRIC_ITEMS.map((item) => {
              const val = metrics ? Number(metrics[item.key]) || 0 : 0;
              return (
                <div
                  key={item.key}
                  className={`rounded-xl border p-4 transition-colors ${
                    item.highlightLlm
                      ? 'border-[#8B5CF6]/40 bg-[#171525]'
                      : 'border-[#262C3A] bg-[#151922]'
                  }`}
                >
                  <p className="text-xs text-[#94A3B8]">{item.label}</p>
                  <p
                    className={`mt-1.5 font-mono text-xl font-bold ${
                      item.highlightLlm ? 'text-[#C4B5FD]' : 'text-[#F8FAFC]'
                    }`}
                  >
                    {summaryLoading && !summary ? '—' : val.toLocaleString('es-AR')}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section aria-label="Inspección de detalle de curación">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-[#F8FAFC]">Inspección de Detalle</h2>
              <span className="rounded-full border border-[#262C3A] bg-[#151922] px-2.5 py-0.5 font-mono text-xs text-[#94A3B8]">
                {totalDetails.toLocaleString('es-AR')} registros
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-[#64748B]" />
              <select
                value={selectedCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                aria-label="Filtrar registros de auditoría por categoría"
                className="rounded-lg border border-[#262C3A] bg-[#151922] px-3 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#E50914] focus:outline-none"
              >
                <option value="">Todas las categorías (12)</option>
                {AUDIT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleCategoryChange('')}
              className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                selectedCategory === ''
                  ? 'border-[#E50914] bg-[#E50914] text-white'
                  : 'border-[#262C3A] bg-[#151922] text-[#94A3B8] hover:bg-[#1E2433] hover:text-white'
              }`}
            >
              TODAS
            </button>
            {AUDIT_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat;
              const isLlm = cat === 'RATING_LLM';
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(active ? '' : cat)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                    active
                      ? isLlm
                        ? 'border-[#8B5CF6] bg-[#8B5CF6] text-white'
                        : 'border-[#E50914] bg-[#E50914] text-white'
                      : isLlm
                        ? 'border-[#8B5CF6]/40 bg-[#8B5CF6]/10 text-[#C4B5FD] hover:bg-[#8B5CF6]/20'
                        : 'border-[#262C3A] bg-[#151922] text-[#94A3B8] hover:bg-[#1E2433] hover:text-white'
                  }`}
                >
                  {isLlm ? <Sparkles className="h-3 w-3" /> : null}
                  {cat}
                </button>
              );
            })}
          </div>

          {detailsError ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#E50914]/40 bg-[#E50914]/10 p-4 text-sm text-[#FCA5A5]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Error al cargar detalles de auditoría: {detailsError.message}</span>
            </div>
          ) : null}

          <div className="mt-5 overflow-hidden rounded-xl border border-[#262C3A] bg-[#151922]">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#262C3A] text-left text-xs">
                <thead className="bg-[#0F131C] text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  <tr>
                    <th className="px-4 py-3.5">Entidad</th>
                    <th className="px-4 py-3.5">ID</th>
                    <th className="px-4 py-3.5">Categoría</th>
                    <th className="px-4 py-3.5">Antes</th>
                    <th className="px-4 py-3.5">Después</th>
                    <th className="px-4 py-3.5">Justificación / Regla aplicada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262C3A]/70">
                  {detailsLoading && items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-[#94A3B8]">
                        <div className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[#E50914]" />
                          Cargando registros de auditoría...
                        </div>
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-[#64748B]">
                        No hay registros de auditoría para el filtro seleccionado.
                      </td>
                    </tr>
                  ) : (
                    items.map((row) => (
                      <tr
                        key={row.id}
                        className="align-top transition-colors hover:bg-[#1E2433]/70"
                      >
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              row.entityType === 'MOVIE'
                                ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            }`}
                          >
                            {row.entityType}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-[#94A3B8]">
                          {row.entityId}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${getCategoryBadgeClass(
                              row.category
                            )}`}
                          >
                            {row.category === 'RATING_LLM' ? (
                              <Sparkles className="h-2.5 w-2.5" />
                            ) : null}
                            {row.category}
                          </span>
                        </td>
                        <td className="max-w-[220px] break-words px-4 py-3.5 font-mono text-[11px] text-[#FCA5A5]">
                          {row.before ?? 'null'}
                        </td>
                        <td className="max-w-[220px] break-words px-4 py-3.5 font-mono text-[11px] text-[#6EE7B7]">
                          {row.after ?? 'null'}
                        </td>
                        <td className="min-w-[260px] max-w-[380px] px-4 py-3.5 leading-relaxed text-[#CBD5E1]">
                          {row.justification || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => setPage(nextPage)}
            summaryText={
              totalDetails > 0
                ? `Mostrando ${startIdx.toLocaleString('es-AR')}–${endIdx.toLocaleString('es-AR')} de ${totalDetails.toLocaleString('es-AR')} registros`
                : ''
            }
            className="mt-6"
          />
        </section>
      </main>
    </div>
  );
}
