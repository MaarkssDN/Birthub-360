/**
 * Mediana pura do fitScore entre candidatos pontuados. Sem pontuado =
 * null; ausência não entra como zero.
 */
export function scoreMedian<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
): number | null {
  const scores = candidates
    .map((candidate) => candidate.fitScoreEstimate)
    .filter((score): score is number => typeof score === 'number' && Number.isFinite(score))
    .sort((a, b) => a - b);
  if (scores.length === 0) return null;
  const middle = Math.floor(scores.length / 2);
  return scores.length % 2 === 1 ? scores[middle] : (scores[middle - 1] + scores[middle]) / 2;
}
