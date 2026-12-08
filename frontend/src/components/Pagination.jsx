import { ArrowLeft, ArrowRight } from 'lucide-react';

function buildPages(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < total - 1) pages.push('ellipsis-right');
  pages.push(total);
  return pages;
}

export default function Pagination({
  page,
  totalPages,
  onPageChange,
  summaryText,
  className = '',
}) {
  if (!totalPages || totalPages <= 1) {
    if (!summaryText) return null;
    return (
      <div className={`flex items-center justify-between text-xs text-[#64748B] ${className}`}>
        <span>{summaryText}</span>
      </div>
    );
  }

  const pages = buildPages(page, totalPages);

  return (
    <div
      className={`flex flex-col items-center justify-between gap-3 sm:flex-row ${className}`}
    >
      <div className="text-xs text-[#64748B]">
        {summaryText || `Página ${page} de ${totalPages}`}
      </div>
      <nav aria-label="Paginación" className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Página anterior"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#262C3A] bg-[#151922] text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>

        {pages.map((item) => {
          if (typeof item === 'string') {
            return (
              <span
                key={item}
                className="flex h-8 w-6 items-center justify-center text-xs text-[#64748B]"
              >
                …
              </span>
            );
          }

          const isActive = item === page;
          return (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex h-8 min-w-[2rem] items-center justify-center rounded-md border px-2 font-mono text-xs font-medium transition-colors ${
                isActive
                  ? 'border-[#E50914] bg-[#E50914] text-white'
                  : 'border-[#262C3A] bg-[#151922] text-[#94A3B8] hover:bg-[#1E2433] hover:text-[#F8FAFC]'
              }`}
            >
              {item}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          aria-label="Página siguiente"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#262C3A] bg-[#151922] text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </nav>
    </div>
  );
}
