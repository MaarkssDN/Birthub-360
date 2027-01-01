/**
 * UFs distintas puras dos candidatos, ordenadas, só siglas válidas de
 * 2 letras – p/ montar filtro sem oferecer opção que não existe na lista.
 */
export function distinctUfs<T extends { uf?: string | null }>(candidates: T[]): string[] {
  const ufs = new Set<string>();
  for (const candidate of candidates) {
    const uf = candidate.uf?.trim().toUpperCase() ?? '';
    if (/^[A-Z]{2}$/.test(uf)) ufs.add(uf);
  }
  return [...ufs].sort((a, b) => a.localeCompare(b));
}
