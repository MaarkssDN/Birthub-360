/**
 * Percentual puro de candidatos quentes (fitScore ≥75) sobre quem tem
 * score. Sem ninguém pontuado = null, nunca 0% enganoso.
 */
export function hotShare<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
): number | null {
  let scored = 0;
  let hot = 0;
  for (const candidate of candidates) {
    const score = candidate.fitScoreEstimate;
    if (typeof score !== 'number' || !Number.isFinite(score)) continue;
    scored += 1;
    if (score >= 75) hot += 1;
  }
  if (scored === 0) return null;
  return Math.round((hot / scored) * 1000) / 10;
}
