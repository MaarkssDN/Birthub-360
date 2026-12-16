/**
 * Ordenação pura de candidatos por nome (sem acento/caixa, estável).
 * Sem nome vai para o fim, nunca para o topo disfarçado de vazio.
 */
function key(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function sortCandidatesByName<T extends { name?: string | null }>(candidates: T[]): T[] {
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => {
      const nameA = a.candidate.name?.trim() ? key(a.candidate.name) : null;
      const nameB = b.candidate.name?.trim() ? key(b.candidate.name) : null;
      if (nameA === null && nameB === null) return a.index - b.index;
      if (nameA === null) return 1;
      if (nameB === null) return -1;
      return nameA.localeCompare(nameB) || a.index - b.index;
    })
    .map(({ candidate }) => candidate);
}
