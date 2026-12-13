/**
 * Amplitude pura do fitScore (max − min) entre pontuados. Menos de
 * dois pontuados = null, nunca amplitude inventada.
 */
export function scoreRange<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
): number | null {
  const scores = candidates
    .map((candidate) => candidate.fitScoreEstimate)
    .filter((score): score is number => typeof score === 'number' && Number.isFinite(score));
  if (scores.length < 2) return null;
  return Math.max(...scores) - Math.min(...scores);
}
