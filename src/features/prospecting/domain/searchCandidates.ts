/**
 * Busca pura de candidatos por nome, sem acento/caixa. Termo vazio
 * devolve a lista intacta (sem filtro), nunca lista vazia enganosa.
 */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function searchCandidatesByName<T extends { name?: string | null }>(
  candidates: T[],
  term: string | null | undefined,
): T[] {
  const needle = term ? normalize(term) : '';
  if (!needle) return [...candidates];
  return candidates.filter((candidate) => candidate.name && normalize(candidate.name).includes(needle));
}
