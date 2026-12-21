/**
 * Agrupamento puro de candidatos por faixa de fitScore (quente ≥75,
 * morno ≥40, frio abaixo, semScore à parte). Preserva ordem interna;
 * ninguém some nem duplica entre grupos.
 */
export interface BandGroups<T> {
  quente: T[];
  morno: T[];
  frio: T[];
  semScore: T[];
}

export function groupByBand<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
): BandGroups<T> {
  const groups: BandGroups<T> = { quente: [], morno: [], frio: [], semScore: [] };
  for (const candidate of candidates) {
    const score = candidate.fitScoreEstimate;
    if (typeof score !== 'number' || !Number.isFinite(score)) groups.semScore.push(candidate);
    else if (score >= 75) groups.quente.push(candidate);
    else if (score >= 40) groups.morno.push(candidate);
    else groups.frio.push(candidate);
  }
  return groups;
}
