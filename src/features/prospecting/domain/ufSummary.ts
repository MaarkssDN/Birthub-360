/**
 * Resumo puro de candidatos por UF. UF ausente/inválida (não é sigla de
 * 2 letras) vira 'desconhecida' e continua no total — soma fecha.
 */
export interface UfCount {
  uf: string;
  count: number;
}

export function summarizeByUf<T extends { uf?: string | null }>(candidates: T[]): UfCount[] {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const raw = candidate.uf?.trim().toUpperCase() ?? '';
    const uf = /^[A-Z]{2}$/.test(raw) ? raw : 'desconhecida';
    counts.set(uf, (counts.get(uf) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([uf, count]) => ({ uf, count }))
    .sort((a, b) => b.count - a.count || a.uf.localeCompare(b.uf));
}
