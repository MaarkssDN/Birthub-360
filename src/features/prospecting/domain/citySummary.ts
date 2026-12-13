/**
 * Resumo puro de candidatos por cidade (sem acento/caixa no agrupamento,
 * rótulo preserva a primeira grafia vista). Cidade ausente vira
 * 'desconhecida' e continua no total.
 */
export interface CityCount {
  city: string;
  count: number;
}

function key(city: string): string {
  return city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function summarizeByCity<T extends { city?: string | null }>(candidates: T[]): CityCount[] {
  const groups = new Map<string, CityCount>();
  for (const candidate of candidates) {
    const raw = candidate.city?.trim();
    const groupKey = raw ? key(raw) : 'desconhecida';
    const existing = groups.get(groupKey);
    if (existing) existing.count += 1;
    else groups.set(groupKey, { city: raw || 'desconhecida', count: 1 });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.city.localeCompare(b.city));
}
