/**
 * Filtro puro de candidatos por UF(s). Lista de UFs vazia/inválida =
 * sem filtro (lista intacta); com filtro, UF ausente fica fora.
 */
export function filterByUf<T extends { uf?: string | null }>(
  candidates: T[],
  ufs: string[] | null | undefined,
): T[] {
  const wanted = new Set(
    (ufs ?? [])
      .map((uf) => uf.trim().toUpperCase())
      .filter((uf) => /^[A-Z]{2}$/.test(uf)),
  );
  if (wanted.size === 0) return [...candidates];
  return candidates.filter((candidate) => {
    const uf = candidate.uf?.trim().toUpperCase() ?? '';
    return wanted.has(uf);
  });
}
