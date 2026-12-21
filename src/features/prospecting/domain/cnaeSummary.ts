/**
 * Contagem pura de candidatos por CNAE (7 dígitos), desc, empate por
 * CNAE asc. Ausente/inválido = 'desconhecido'; soma fecha com o total.
 */
export interface CnaeCount {
  cnae: string;
  count: number;
}

export function summarizeCnaes<T extends { cnae?: string | null }>(candidates: T[]): CnaeCount[] {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const digits = (candidate.cnae ?? '').replace(/\D/g, '');
    const key = digits.length === 7 ? digits : 'desconhecido';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([cnae, count]) => ({ cnae, count }))
    .sort((a, b) => b.count - a.count || a.cnae.localeCompare(b.cnae));
}
