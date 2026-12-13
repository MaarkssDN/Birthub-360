/**
 * Cidades distintas puras dos candidatos (agrupa sem acento/caixa,
 * preserva a primeira grafia, ordena sem acento). Cidade ausente não
 * vira opção de filtro.
 */
function key(city: string): string {
  return city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function distinctCities<T extends { city?: string | null }>(candidates: T[]): string[] {
  const cities = new Map<string, string>();
  for (const candidate of candidates) {
    const raw = candidate.city?.trim();
    if (!raw) continue;
    const groupKey = key(raw);
    if (!cities.has(groupKey)) cities.set(groupKey, raw);
  }
  return [...cities.values()].sort((a, b) => key(a).localeCompare(key(b)));
}
