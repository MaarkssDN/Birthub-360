/**
 * Filtro puro por fitScore mínimo. Sem mínimo (null/inválido) devolve a
 * lista intacta; com mínimo, quem não tem score válido fica fora —
 * ausência nunca passa como se fosse score suficiente.
 */
export function filterByMinScore<T extends { fitScoreEstimate?: number | null }>(
  candidates: T[],
  minScore: number | null | undefined,
): T[] {
  if (typeof minScore !== 'number' || !Number.isFinite(minScore)) return [...candidates];
  const threshold = Math.min(100, Math.max(0, minScore));
  return candidates.filter(
    (candidate) =>
      typeof candidate.fitScoreEstimate === 'number' &&
      Number.isFinite(candidate.fitScoreEstimate) &&
      candidate.fitScoreEstimate >= threshold,
  );
}
