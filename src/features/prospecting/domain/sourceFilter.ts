/**
 * Filtro puro de candidatos por fonte(s), caixa-insensível. Lista
 * vazia = sem filtro; com filtro, fonte ausente fica fora.
 */
export function filterBySource<T extends { source?: string | null }>(
  candidates: T[],
  sources: string[] | null | undefined,
): T[] {
  const wanted = new Set(
    (sources ?? []).map((source) => source.trim().toLowerCase()).filter(Boolean),
  );
  if (wanted.size === 0) return [...candidates];
  return candidates.filter(
    (candidate) => candidate.source && wanted.has(candidate.source.trim().toLowerCase()),
  );
}
