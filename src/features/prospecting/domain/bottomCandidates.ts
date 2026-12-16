/**
 * Menores fitScores puros (para revisão/descarte assistido): só quem
 * tem score válido, asc, empate estável, teto 100. Sem score não é
 * "pior" — fica fora.
 */
export function bottomCandidates<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
  limit: number,
): T[] {
  const capped = Math.max(0, Math.min(100, Math.floor(limit) || 0));
  return candidates
    .filter(
      (candidate) =>
        typeof candidate.fitScoreEstimate === 'number' &&
        Number.isFinite(candidate.fitScoreEstimate),
    )
    .sort((a, b) => (a.fitScoreEstimate as number) - (b.fitScoreEstimate as number))
    .slice(0, capped);
}
