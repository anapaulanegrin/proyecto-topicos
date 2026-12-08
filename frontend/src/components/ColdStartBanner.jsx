import { RefreshCw } from 'lucide-react';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';

const STATUS_LABELS = {
  INITIALIZING: 'Inicializando servicios y semilla',
  CLEANING: 'Curación de datos en progreso',
  INDEXING: 'Indexación de recomendaciones en progreso',
};

export default function ColdStartBanner() {
  const { isColdStart, status } = useSystemStatus();

  if (!isColdStart) return null;

  const phaseDetail = STATUS_LABELS[status] || 'Curación e indexación inicial en progreso';

  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto mt-6 max-w-7xl px-4 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-4 rounded-xl border border-[#F59E0B]/60 bg-[#292011] px-5 py-4 shadow-lg shadow-black/30 sm:flex-row sm:items-center sm:justify-between">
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
              — Podés explorar el catálogo y leer sinopsis y reseñas, pero las recomendaciones y
              nuevos votos se habilitarán automáticamente al finalizar.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
          <span className="rounded-md border border-[#F59E0B]/50 bg-[#1E170A] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#F59E0B]">
            COLD START · {status}
          </span>
        </div>
      </div>
    </div>
  );
}
