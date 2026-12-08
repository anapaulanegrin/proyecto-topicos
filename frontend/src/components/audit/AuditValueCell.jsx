// Resalta espacios al inicio, al final o repetidos para que los trims sean visibles en HTML.
function renderQuotedString(text) {
  const tokens = text.split(/(^\s+|\s+$|\s{2,})/g).filter((part) => part.length > 0);

  return (
    <span className="whitespace-pre-wrap break-words">
      &quot;
      {tokens.map((part, idx) => {
        const isExtraSpace =
          /^\s+$/.test(part) && (idx === 0 || idx === tokens.length - 1 || part.length > 1);
        if (isExtraSpace) {
          return (
            <span
              key={idx}
              title="Espacio en blanco sobrante"
              className="mx-px rounded bg-amber-400/25 px-0.5 text-amber-200"
            >
              {'␣'.repeat(part.length)}
            </span>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
      &quot;
    </span>
  );
}

// Preserva comillas y corchetes para distinguir tipos (ej. "4" vs 4 o string vs arreglo).
function renderFormattedValue(value) {
  if (value === null || value === undefined) {
    return <span className="italic opacity-70">null</span>;
  }
  if (typeof value === 'string') {
    return renderQuotedString(value);
  }
  if (Array.isArray(value)) {
    return (
      <span>
        [
        {value.map((item, idx) => (
          <span key={idx}>
            {idx > 0 ? ', ' : null}
            {renderFormattedValue(item)}
          </span>
        ))}
        ]
      </span>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    return (
      <span>
        {'{ '}
        {entries.map(([k, v], idx) => (
          <span key={k}>
            {idx > 0 ? ', ' : null}
            {k}: {renderFormattedValue(v)}
          </span>
        ))}
        {' }'}
      </span>
    );
  }
  return <span>{String(value)}</span>;
}

// Convierte los strings JSON de before/after en pares clave-valor legibles.
export default function AuditValueCell({ rawValue, isAfter = false }) {
  if (rawValue === null || rawValue === undefined || rawValue === 'null' || rawValue === '') {
    return (
      <span
        className={`inline-flex rounded px-2 py-0.5 text-[11px] font-medium ${
          isAfter
            ? 'border border-[#E50914]/35 bg-[#E50914]/10 text-[#FCA5A5]'
            : 'border border-[#262C3A] bg-[#0F131C] text-[#64748B]'
        }`}
      >
        {isAfter ? 'Registro eliminado' : 'Sin valor'}
      </span>
    );
  }

  let parsed = null;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    parsed = null;
  }

  const toneClass = isAfter ? 'text-[#6EE7B7]' : 'text-[#FCA5A5]';

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const entries = Object.entries(parsed);
    if (entries.length === 0) {
      return <span className="text-[11px] text-[#64748B]">—</span>;
    }
    return (
      <dl className="space-y-1">
        {entries.map(([key, value]) => (
          <div key={key} className="flex flex-wrap items-baseline gap-1.5 leading-snug">
            <dt className="font-mono text-[10px] uppercase tracking-wide text-[#64748B]">
              {key}:
            </dt>
            <dd className={`break-words font-mono text-[11px] ${toneClass}`}>
              {renderFormattedValue(value)}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <span className={`break-words font-mono text-[11px] ${toneClass}`}>
      {renderFormattedValue(parsed ?? rawValue)}
    </span>
  );
}
