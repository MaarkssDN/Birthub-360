/**
 * Contagem pura por faixa de fitScore (quente ≥75, morno ≥40, frio
 * abaixo, sem score à parte). Soma sempre fecha com o total da lista.
 */
export interface BandSummary {
  quente: number;
  morno: number;
  frio: number;
  semScore: number;
  total: number;
}

export function summarizeBands<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
): BandSummary {
  const summary: BandSummary = {
    quente: 0,
    morno: 0,
    frio: 0,
    semScore: 0,
    total: candidates.length,
  };
  for (const candidate of candidates) {
    const score = candidate.fitScoreEstimate;
    if (typeof score !== 'number' || !Number.isFinite(score)) summary.semScore += 1;
    else if (score >= 75) summary.quente += 1;
    else if (score >= 40) summary.morno += 1;
    else summary.frio += 1;
  }
  return summary;
}
