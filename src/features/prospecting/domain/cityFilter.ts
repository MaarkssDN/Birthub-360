/**
 * Filtro puro de candidatos por cidade(s), sem acento/caixa.
 * Lista vazia = sem filtro; com filtro, cidade ausente fica fora.
 */
function key(city: string): string {
  return city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function filterByCity<T extends { city?: string | null }>(
  candidates: T[],
  cities: string[] | null | undefined,
): T[] {
  const wanted = new Set((cities ?? []).map(key).filter(Boolean));
  if (wanted.size === 0) return [...candidates];
  return candidates.filter((candidate) => candidate.city && wanted.has(key(candidate.city)));
}
