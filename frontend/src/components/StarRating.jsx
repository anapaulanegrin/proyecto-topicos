import { useState } from 'react';
import { Star } from 'lucide-react';

const SIZES = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-7 w-7',
};

export default function StarRating({
  value = 0,
  onChange,
  readOnly = false,
  disabled = false,
  size = 'md',
  max = 5,
  className = '',
}) {
  const [hovered, setHovered] = useState(0);
  const activeValue = !readOnly && !disabled && hovered > 0 ? hovered : value;
  const iconClass = SIZES[size] || SIZES.md;

  return (
    <div
      className={`inline-flex items-center gap-1 ${className}`}
      role={readOnly ? 'img' : 'radiogroup'}
      aria-label={`Calificación ${value} de ${max} estrellas`}
      onMouseLeave={() => setHovered(0)}
    >
      {Array.from({ length: max }, (_, idx) => {
        const starValue = idx + 1;
        const isFilled = starValue <= Math.round(activeValue);

        if (readOnly) {
          return (
            <Star
              key={starValue}
              className={`${iconClass} ${
                isFilled
                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                  : 'fill-transparent text-[#475569]'
              }`}
            />
          );
        }

        return (
          <button
            key={starValue}
            type="button"
            disabled={disabled}
            onMouseEnter={() => !disabled && setHovered(starValue)}
            onClick={() => !disabled && onChange?.(starValue)}
            aria-label={`${starValue} ${starValue === 1 ? 'estrella' : 'estrellas'}`}
            aria-checked={value === starValue}
            role="radio"
            className={`rounded p-0.5 transition-transform focus:outline-none focus:ring-2 focus:ring-[#F59E0B]/50 ${
              disabled
                ? 'cursor-not-allowed opacity-40'
                : 'cursor-pointer hover:scale-110'
            }`}
          >
            <Star
              className={`${iconClass} transition-colors ${
                isFilled
                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                  : 'fill-transparent text-[#475569] hover:text-[#F59E0B]/70'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}
