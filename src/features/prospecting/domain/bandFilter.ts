/**
 * Filtro puro de candidatos por faixa(s) de fitScore. Lista vazia ou
 * faixa desconhecida = sem filtro; sem score só entra se 'sem_score'
 * estiver pedida explicitamente.
 */
export type FitBand = 'quente' | 'morno' | 'frio' | 'sem_score';

function bandOf(score: number | null | undefined): FitBand {
  if (typeof score !== 'number' || !Number.isFinite(score)) return 'sem_score';
  if (score >= 75) return 'quente';
  if (score >= 40) return 'morno';
  return 'frio';
}

export function filterByBand<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
  bands: string[] | null | undefined,
): T[] {
  const wanted = new Set(
    (bands ?? []).filter((b): b is FitBand => ['quente', 'morno', 'frio', 'sem_score'].includes(b)),
  );
  if (wanted.size === 0) return [...candidates];
  return candidates.filter((candidate) => wanted.has(bandOf(candidate.fitScoreEstimate)));
}
