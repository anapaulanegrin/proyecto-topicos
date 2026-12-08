import { Check, RefreshCw } from 'lucide-react';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';

const STATUS_LABELS = {
  INITIALIZING: 'Preparando el catálogo inicial',
  CLEANING: 'Curación de datos en progreso',
  INDEXING: 'Generando recomendaciones personalizadas',
};

const STATUS_BADGES = {
  INITIALIZING: 'Carga inicial',
  CLEANING: 'Curando catálogo',
  INDEXING: 'Indexando',
};

const LIFECYCLE_STEPS = [
  { key: 'INITIALIZING', label: '1. Carga inicial' },
  { key: 'CLEANING', label: '2. Curación' },
  { key: 'INDEXING', label: '3. Indexación' },
];

const DEFAULT_PROGRESS = {
  INITIALIZING: 3,
  CLEANING: 15,
  INDEXING: 95,
};

export default function ColdStartBanner() {
  const { isColdStart, status, progress, stageDetail } = useSystemStatus();

  if (!isColdStart) return null;

  const phaseDetail = STATUS_LABELS[status] || 'Curación e indexación en progreso';
  const badgeLabel = STATUS_BADGES[status] || 'En progreso';
  const activeIdx = Math.max(
    0,
    LIFECYCLE_STEPS.findIndex((step) => step.key === status)
  );
  const hasRealProgress = typeof progress === 'number';
  const barPercent = hasRealProgress
    ? Math.max(2, Math.min(100, progress))
    : DEFAULT_PROGRESS[status] ?? 10;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto mt-6 max-w-7xl px-4 sm:px-6 lg:px-8"
    >
      <div className="rounded-xl border border-[#F59E0B]/60 bg-[#292011] px-5 py-4 shadow-lg shadow-black/30">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4 sm:items-center">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]">
              <RefreshCw className="h-5 w-5 animate-spin" style={{ animationDuration: '3s' }} />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                Preparando tu experiencia · {phaseDetail}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-[#E2E8F0]">
                <strong className="font-semibold text-[#F8FAFC]">
                  Curación e indexación inicial en progreso
                </strong>{' '}
                — Podés explorar el catálogo y leer sinopsis y reseñas, pero las recomendaciones,
                tu lista y nuevos votos se habilitarán automáticamente al finalizar.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
            <span className="rounded-md border border-[#F59E0B]/50 bg-[#1E170A] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#F59E0B]">
              {badgeLabel}
            </span>
          </div>
        </div>

        <div className="mt-4 border-t border-[#F59E0B]/20 pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {LIFECYCLE_STEPS.map((step, idx) => {
                const done = idx < activeIdx;
                const current = idx === activeIdx;
                return (
                  <span
                    key={step.key}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] ${
                      done
                        ? 'bg-[#10B981]/15 text-[#6EE7B7]'
                        : current
                          ? 'border border-[#F59E0B]/50 bg-[#F59E0B]/15 font-semibold text-[#FDE68A]'
                          : 'bg-[#1E170A]/80 text-[#94A3B8]/70'
                    }`}
                  >
                    {done ? <Check className="h-3 w-3" /> : null}
                    {step.label}
                  </span>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#FDE68A]">
              <span>{stageDetail || phaseDetail}</span>
              {hasRealProgress ? (
                <span className="font-mono font-bold text-[#F59E0B]">{progress}%</span>
              ) : null}
            </div>
          </div>

          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={barPercent}
            aria-label="Progreso de curación del catálogo"
            className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#1A140B]"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#D97706] to-[#F59E0B] transition-all duration-700 ease-out"
              style={{ width: `${barPercent}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
