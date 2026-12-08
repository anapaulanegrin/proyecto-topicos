import { Languages, Loader2, RotateCcw } from 'lucide-react';

export const TARGET_LANGUAGES = [
  { code: 'es', label: 'ES', name: 'español' },
  { code: 'pt', label: 'PT', name: 'portugués' },
  { code: 'fr', label: 'FR', name: 'francés' },
  { code: 'it', label: 'IT', name: 'italiano' },
  { code: 'de', label: 'DE', name: 'alemán' },
];

export default function TranslationControls({
  targetLang,
  isTranslated,
  translating,
  onTranslate,
  onReset,
  onLanguageChange,
  resetLabel = 'Ver original',
  selectAriaLabel = 'Idioma destino de traducción',
  compact = false,
}) {
  const selectedLang =
    TARGET_LANGUAGES.find((l) => l.code === targetLang) || TARGET_LANGUAGES[0];

  const buttonPadding = compact ? 'px-3 py-1.5' : 'px-3.5 py-2';
  const selectHeight = compact ? 'h-[30px] px-2 bg-[#151922]' : 'h-[34px] px-2.5 bg-[#0B0D12]';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {isTranslated ? (
        <button
          type="button"
          onClick={onReset}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-[#262C3A] bg-[#0B0D12] ${buttonPadding} text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E2433] hover:text-white`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {resetLabel}
        </button>
      ) : (
        <button
          type="button"
          disabled={translating}
          onClick={() => onTranslate(targetLang)}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-[#E50914]/40 bg-[#241319] ${buttonPadding} text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#E50914]/70 hover:bg-[#2F161F] disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {translating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E50914]" />
          ) : (
            <Languages className="h-3.5 w-3.5 text-[#E50914]" />
          )}
          {translating ? 'Traduciendo...' : `Traducir al ${selectedLang.name}`}
        </button>
      )}

      <select
        value={targetLang}
        onChange={(e) => onLanguageChange(e.target.value)}
        disabled={translating}
        aria-label={selectAriaLabel}
        className={`rounded-lg border border-[#262C3A] font-mono text-xs font-semibold text-[#CBD5E1] focus:border-[#E50914] focus:outline-none disabled:opacity-50 ${selectHeight}`}
      >
        {TARGET_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code} className="bg-[#151922]">
            {lang.label}
          </option>
        ))}
      </select>
    </div>
  );
}
