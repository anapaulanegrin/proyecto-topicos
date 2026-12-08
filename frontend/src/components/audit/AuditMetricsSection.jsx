import { useMemo } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  CheckCircle2,
  Database,
  Film,
  MessageSquare,
  Sparkles,
} from 'lucide-react';

export const METRIC_ITEMS = [
  { key: 'moviesDeduplicated', label: 'Películas deduplicadas', entity: 'Películas', category: 'MOVIE_DEDUP' },
  { key: 'yearsNormalized', label: 'Años normalizados', entity: 'Películas', category: 'YEAR_RUNTIME' },
  { key: 'runtimesFixed', label: 'Duraciones corregidas', entity: 'Películas', category: 'YEAR_RUNTIME' },
  { key: 'genresNormalized', label: 'Géneros normalizados', entity: 'Películas', category: 'GENRES' },
  { key: 'imdbRatingsFixed', label: 'Ratings IMDb ajustados', entity: 'Películas', category: 'IMDB_TITLE' },
  { key: 'imdbVotesNormalized', label: 'Votos IMDb normalizados', entity: 'Películas', category: 'IMDB_TITLE' },
  { key: 'titlesTrimmed', label: 'Títulos limpiados', entity: 'Películas', category: 'IMDB_TITLE' },
  { key: 'spamReviewsPurged', label: 'Comentarios spam purgados', entity: 'Reseñas', category: 'SPAM_REVIEW' },
  { key: 'datesNormalized', label: 'Fechas normalizadas', entity: 'Reseñas', category: 'DATE' },
  { key: 'orphanReviewsRemoved', label: 'Reseñas huérfanas eliminadas', entity: 'Reseñas', category: 'ORPHAN_REVIEW' },
  { key: 'duplicateVotesResolved', label: 'Colisiones de votos resueltas', entity: 'Reseñas', category: 'DUPLICATE_VOTE' },
  { key: 'ratingsCastFromString', label: 'Puntajes convertidos a número', entity: 'Reseñas', category: 'RATING_CAST' },
  { key: 'usersAnonymized', label: 'Usuarios anonimizados', entity: 'Reseñas', category: 'USER_ANONYMIZED' },
  {
    key: 'ratingsImputedByLlm',
    label: 'Ratings inferidos por Gemini LLM',
    entity: 'Gemini LLM',
    category: 'RATING_LLM',
    highlightLlm: true,
  },
  { key: 'ratingsUnresolved', label: 'Ratings no resueltos (descartados)', entity: 'Reseñas', category: 'RATING_UNRESOLVED' },
];

export default function AuditMetricsSection({
  summary,
  loading,
  selectedCategory,
  onSelectCategory,
}) {
  const metrics = summary?.metrics;

  const totalAnomalies = useMemo(() => {
    if (!metrics) return 0;
    return METRIC_ITEMS.reduce((acc, item) => acc + (Number(metrics[item.key]) || 0), 0);
  }, [metrics]);

  const moviesDelta =
    summary != null ? (summary.moviesFinal ?? 0) - (summary.moviesInitial ?? 0) : 0;
  const reviewsDelta =
    summary != null ? (summary.reviewsFinal ?? 0) - (summary.reviewsInitial ?? 0) : 0;

  return (
    <>
      <section aria-label="Comparativa antes y después de la curación">
        <div className="mb-4">
          <h2 className="text-lg font-bold text-[#F8FAFC]">Impacto en el Dataset</h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Volumen de películas y reseñas antes y después de ejecutar el pipeline de curación.
          </p>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-[1fr_auto_1fr]">
          <div className="rounded-2xl border border-[#262C3A] bg-[#151922] p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#F8FAFC]">Estado previo a la curación</h3>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#262C3A] bg-[#0F131C] px-2.5 py-0.5 text-[11px] font-medium text-[#94A3B8]">
                <Database className="h-3 w-3" />
                Dataset crudo
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#262C3A]/80 bg-[#0F131C] p-4">
                <div className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
                  <Film className="h-3.5 w-3.5 text-[#64748B]" />
                  <span>Películas</span>
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                  {loading && !summary
                    ? '—'
                    : (summary?.moviesInitial ?? 0).toLocaleString('es-AR')}
                </p>
              </div>

              <div className="rounded-xl border border-[#262C3A]/80 bg-[#0F131C] p-4">
                <div className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
                  <MessageSquare className="h-3.5 w-3.5 text-[#64748B]" />
                  <span>Reseñas</span>
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                  {loading && !summary
                    ? '—'
                    : (summary?.reviewsInitial ?? 0).toLocaleString('es-AR')}
                </p>
              </div>
            </div>
          </div>

          <div className="hidden items-center justify-center md:flex">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#262C3A] bg-[#151922] text-[#94A3B8]">
              <ArrowRight className="h-4 w-4" />
            </div>
          </div>

          <div className="rounded-2xl border border-[#10B981]/35 bg-[#111B19] p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#F8FAFC]">Estado posterior a la curación</h3>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/40 bg-[#10B981]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#6EE7B7]">
                <CheckCircle2 className="h-3 w-3" />
                Dataset curado
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#10B981]/20 bg-[#0B1211]/80 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-[#A7F3D0]">
                  <span className="inline-flex items-center gap-1.5">
                    <Film className="h-3.5 w-3.5 text-[#10B981]" />
                    Películas
                  </span>
                  {summary && moviesDelta !== 0 ? (
                    <span className="rounded bg-[#10B981]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#6EE7B7]">
                      {moviesDelta.toLocaleString('es-AR')}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                  {loading && !summary
                    ? '—'
                    : (summary?.moviesFinal ?? 0).toLocaleString('es-AR')}
                </p>
              </div>

              <div className="rounded-xl border border-[#10B981]/20 bg-[#0B1211]/80 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-[#A7F3D0]">
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-[#10B981]" />
                    Reseñas
                  </span>
                  {summary && reviewsDelta !== 0 ? (
                    <span className="rounded bg-[#10B981]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#6EE7B7]">
                      {reviewsDelta.toLocaleString('es-AR')}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                  {loading && !summary
                    ? '—'
                    : (summary?.reviewsFinal ?? 0).toLocaleString('es-AR')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="Desglose de acciones de saneamiento"
        className="rounded-2xl border border-[#262C3A] bg-[#12161F] p-6"
      >
        <div className="flex flex-col gap-3 border-b border-[#262C3A] pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#10B981]">
              <CheckCircle2 className="h-4 w-4" />
              <span>Total de saneamiento aplicado</span>
            </div>
            <h2 className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
              <span className="font-mono text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-4xl">
                {loading && !summary ? '—' : totalAnomalies.toLocaleString('es-AR')}
              </span>
              <span className="text-lg font-bold text-[#CBD5E1] sm:text-xl">
                acciones de saneamiento
              </span>
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Desglose completo de las anomalías corregidas abajo (reglas deterministas e inferencia con Gemini LLM).
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#262C3A] bg-[#151922] px-3 py-1.5 text-[11px] text-[#94A3B8] sm:self-auto">
            <ArrowDownRight className="h-3.5 w-3.5 text-[#E50914]" />
            Hacé clic en una tarjeta para filtrar el registro abajo
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {METRIC_ITEMS.map((item) => {
            const val = metrics ? Number(metrics[item.key]) || 0 : 0;
            const isSelected = selectedCategory === item.category;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectCategory(item.category)}
                className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                  isSelected
                    ? item.highlightLlm
                      ? 'border-[#8B5CF6] bg-[#1E1833] ring-1 ring-[#8B5CF6]'
                      : 'border-[#E50914] bg-[#21151B] ring-1 ring-[#E50914]'
                    : item.highlightLlm
                      ? 'border-[#8B5CF6]/40 bg-[#171525] hover:border-[#8B5CF6] hover:bg-[#1E1833]'
                      : 'border-[#262C3A] bg-[#151922] hover:border-[#475569] hover:bg-[#1A202D]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      item.highlightLlm
                        ? 'bg-[#8B5CF6]/20 text-[#C4B5FD]'
                        : 'bg-[#0F131C] text-[#64748B]'
                    }`}
                  >
                    {item.highlightLlm ? <Sparkles className="h-2.5 w-2.5" /> : null}
                    {item.entity}
                  </span>

                  <ArrowDownRight
                    className={`h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5 ${
                      isSelected
                        ? item.highlightLlm
                          ? 'text-[#C4B5FD]'
                          : 'text-[#FCA5A5]'
                        : 'text-[#64748B] group-hover:text-[#CBD5E1]'
                    }`}
                  />
                </div>

                <p className="mt-3 text-xs font-medium text-[#CBD5E1]">{item.label}</p>

                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span
                    className={`font-mono text-2xl font-bold ${
                      item.highlightLlm ? 'text-[#C4B5FD]' : 'text-[#F8FAFC]'
                    }`}
                  >
                    {loading && !summary ? '—' : val.toLocaleString('es-AR')}
                  </span>
                  <span className="font-mono text-[10px] text-[#64748B]">{item.category}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
