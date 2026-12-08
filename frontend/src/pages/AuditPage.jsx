import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@apollo/client';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Filter,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { GET_AUDIT_DETAILS, GET_AUDIT_SUMMARY } from '../graphql/queries.js';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';
import { formatDateTime } from '../utils/formatDate.js';
import AuditMetricsSection from '../components/audit/AuditMetricsSection.jsx';
import AuditValueCell from '../components/audit/AuditValueCell.jsx';
import Pagination from '../components/Pagination.jsx';

const CATEGORY_META = {
  MOVIE_DEDUP: { label: 'Películas duplicadas', tone: 'amber' },
  YEAR_RUNTIME: { label: 'Años y duraciones', tone: 'neutral' },
  GENRES: { label: 'Géneros', tone: 'neutral' },
  IMDB_TITLE: { label: 'IMDb y títulos', tone: 'neutral' },
  SPAM_REVIEW: { label: 'Reseñas spam', tone: 'red' },
  DATE: { label: 'Fechas', tone: 'neutral' },
  ORPHAN_REVIEW: { label: 'Reseñas huérfanas', tone: 'red' },
  DUPLICATE_VOTE: { label: 'Votos duplicados', tone: 'amber' },
  RATING_LLM: { label: 'Ratings inferidos (Gemini)', tone: 'purple' },
  RATING_CAST: { label: 'Conversión de puntaje', tone: 'neutral' },
  USER_ANONYMIZED: { label: 'Usuarios anonimizados', tone: 'neutral' },
  RATING_UNRESOLVED: { label: 'Ratings no resueltos', tone: 'red' },
};

const AUDIT_CATEGORIES = Object.keys(CATEGORY_META);
const DETAILS_PER_PAGE = 25;

function getCategoryBadgeClass(category) {
  const tone = CATEGORY_META[category]?.tone;
  if (tone === 'purple') {
    return 'border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[#C4B5FD]';
  }
  if (tone === 'red') {
    return 'border-[#E50914]/40 bg-[#E50914]/15 text-[#FCA5A5]';
  }
  if (tone === 'amber') {
    return 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FDE68A]';
  }
  return 'border-[#262C3A] bg-[#1E2433] text-[#CBD5E1]';
}

export default function AuditPage() {
  const { status, isReady } = useSystemStatus();
  const [selectedCategory, setSelectedCategory] = useState('');
  const [page, setPage] = useState(1);
  const detailsSectionRef = useRef(null);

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
    previousData: previousDetailsData,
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
  const detailsPage = (detailsData ?? previousDetailsData)?.auditDetails;
  const items = detailsPage?.items ?? [];
  const totalDetails = detailsPage?.total ?? 0;
  const totalPages = detailsPage?.totalPages ?? 1;

  function handleCategoryChange(nextCategory) {
    setSelectedCategory(nextCategory);
    setPage(1);
  }

  function handleSelectMetricCard(category) {
    setSelectedCategory(category);
    setPage(1);
    requestAnimationFrame(() => {
      detailsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function handleRefresh() {
    refetchSummary().catch(() => {});
    refetchDetails().catch(() => {});
  }

  const startIdx = totalDetails === 0 ? 0 : (page - 1) * DETAILS_PER_PAGE + 1;
  const endIdx = Math.min(page * DETAILS_PER_PAGE, totalDetails);
  const selectedCategoryMeta = selectedCategory ? CATEGORY_META[selectedCategory] : null;

  return (
    <div className="min-h-screen bg-[#0B0D12] pb-20 text-[#F8FAFC]">
      <header className="border-b border-[#262C3A] bg-[#0B0D12]/95">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#94A3B8]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#E50914]" />
              <span>Panel de Evaluación · /audit</span>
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
        {summaryError ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#E50914]/40 bg-[#E50914]/10 p-4 text-sm text-[#FCA5A5]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Error al cargar resumen de auditoría: {summaryError.message}</span>
          </div>
        ) : null}

        <AuditMetricsSection
          summary={summary}
          loading={summaryLoading}
          selectedCategory={selectedCategory}
          onSelectCategory={handleSelectMetricCard}
        />

        <section
          ref={detailsSectionRef}
          aria-label="Registro completo de auditoría"
          className="scroll-mt-6"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <FileText className="h-5 w-5 text-[#E50914]" />
                <h2 className="text-lg font-bold text-[#F8FAFC]">
                  Registro Completo de Cambios
                </h2>
                <span className="rounded-full border border-[#262C3A] bg-[#151922] px-2.5 py-0.5 font-mono text-xs text-[#94A3B8]">
                  {totalDetails.toLocaleString('es-AR')} registros
                </span>
                {detailsLoading && items.length > 0 ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#94A3B8]" />
                ) : null}
              </div>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Detalle fila por fila de cada modificación o descarte. El total de filas puede ser levemente menor al de acciones porque una misma película agrupa varios campos corregidos en un solo registro.
              </p>
            </div>

            {selectedCategoryMeta ? (
              <button
                type="button"
                onClick={() => handleCategoryChange('')}
                className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#262C3A] bg-[#151922] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2433] hover:text-white sm:self-auto"
              >
                <X className="h-3.5 w-3.5" />
                Quitar filtro ({selectedCategoryMeta.label})
              </button>
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
              <Filter className="h-3 w-3" />
              Categoría:
            </span>
            <button
              type="button"
              onClick={() => handleCategoryChange('')}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                selectedCategory === ''
                  ? 'border-[#E50914] bg-[#E50914] text-white'
                  : 'border-[#262C3A] bg-[#151922] text-[#94A3B8] hover:bg-[#1E2433] hover:text-white'
              }`}
            >
              Todas
            </button>
            {AUDIT_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat;
              const isLlm = cat === 'RATING_LLM';
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(active ? '' : cat)}
                  title={cat}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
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
                  {CATEGORY_META[cat].label}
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
                    <th className="px-4 py-3.5">Categoría</th>
                    <th className="px-4 py-3.5">Valor anterior</th>
                    <th className="px-4 py-3.5">Valor posterior</th>
                    <th className="px-4 py-3.5">Regla aplicada / Justificación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262C3A]/70">
                  {detailsLoading && items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center text-[#94A3B8]">
                        <div className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[#E50914]" />
                          Cargando registros de auditoría...
                        </div>
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center text-[#64748B]">
                        No hay registros de auditoría para el filtro seleccionado.
                      </td>
                    </tr>
                  ) : (
                    items.map((row) => {
                      const catMeta = CATEGORY_META[row.category];
                      const isMovie = row.entityType === 'MOVIE';

                      return (
                        <tr
                          key={row.id}
                          className="align-top transition-colors hover:bg-[#1E2433]/60"
                        >
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span
                              className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                isMovie
                                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              }`}
                            >
                              {isMovie ? 'Película' : 'Reseña'}
                            </span>
                            <p
                              className="mt-1.5 font-mono text-[10px] text-[#64748B]"
                              title={`ID: ${row.entityId}`}
                            >
                              {row.entityId}
                            </p>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${getCategoryBadgeClass(
                                row.category
                              )}`}
                            >
                              {row.category === 'RATING_LLM' ? (
                                <Sparkles className="h-2.5 w-2.5" />
                              ) : null}
                              {catMeta?.label ?? row.category}
                            </span>
                            <p className="mt-1 font-mono text-[10px] text-[#64748B]">
                              {row.category}
                            </p>
                          </td>

                          <td className="max-w-[240px] px-4 py-3.5">
                            <AuditValueCell rawValue={row.before} />
                          </td>

                          <td className="max-w-[240px] px-4 py-3.5">
                            <AuditValueCell rawValue={row.after} isAfter />
                          </td>

                          <td className="min-w-[260px] max-w-[380px] px-4 py-3.5 leading-relaxed text-[#CBD5E1]">
                            {row.justification || '—'}
                          </td>
                        </tr>
                      );
                    })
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
