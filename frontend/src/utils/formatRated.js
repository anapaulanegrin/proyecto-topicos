const RATED_MAP = {
  G: { label: 'ATP', description: 'Apta para todo público (G)' },
  'TV-G': { label: 'ATP', description: 'Apta para todo público (TV-G)' },
  'TV-Y': { label: 'ATP', description: 'Apta para todo público (TV-Y)' },
  APPROVED: { label: 'ATP', description: 'Aprobada para exhibición general (Approved)' },
  PASSED: { label: 'ATP', description: 'Aprobada para exhibición general (Passed)' },
  PG: { label: '+7', description: 'Apta con supervisión de adultos (PG)' },
  'TV-PG': { label: '+7', description: 'Apta con supervisión de adultos (TV-PG)' },
  'TV-Y7': { label: '+7', description: 'Recomendada para mayores de 7 años (TV-Y7)' },
  GP: { label: '+7', description: 'Apta con supervisión de adultos (GP)' },
  'PG-13': { label: '+13', description: 'Recomendada para mayores de 13 años (PG-13)' },
  'TV-14': { label: '+14', description: 'Recomendada para mayores de 14 años (TV-14)' },
  R: { label: '+17', description: 'Mayores de 17 años o con adulto (R)' },
  M: { label: '+16', description: 'Público maduro (M)' },
  'TV-MA': { label: '+18', description: 'Solo público adulto (TV-MA)' },
  'NC-17': { label: '+18', description: 'Solo mayores de 18 años (NC-17)' },
  X: { label: '+18', description: 'Solo adultos (X)' },
  AO: { label: '+18', description: 'Solo adultos (AO)' },
  UNRATED: { label: 'Sin clasificar', description: 'Película sin clasificación oficial (Unrated)' },
  'NOT RATED': { label: 'Sin clasificar', description: 'Película sin clasificación oficial (Not Rated)' },
  NR: { label: 'Sin clasificar', description: 'Película sin clasificación oficial (NR)' },
};

export function formatRated(rawRated) {
  if (!rawRated || !String(rawRated).trim()) return null;
  const key = String(rawRated).trim().toUpperCase();
  if (RATED_MAP[key]) {
    return RATED_MAP[key];
  }
  return {
    label: String(rawRated).trim(),
    description: `Clasificación: ${String(rawRated).trim()}`,
  };
}
