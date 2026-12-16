/**
 * Marca pura de duplicados por CNPJ sem descartar ninguém: primeira
 * ocorrência não é duplicada, repetições são. Sem CNPJ válido nunca
 * é duplicado (não dá para afirmar que é a mesma empresa).
 */
export interface DuplicateMark<T> {
  candidate: T;
  isDuplicate: boolean;
}

export function markDuplicates<T extends { cnpj?: string | null }>(
  candidates: T[],
): Array<DuplicateMark<T>> {
  const seen = new Set<string>();
  return candidates.map((candidate) => {
    const cnpj = (candidate.cnpj ?? '').replace(/\D/g, '');
    if (cnpj.length !== 14) return { candidate, isDuplicate: false };
    const isDuplicate = seen.has(cnpj);
    seen.add(cnpj);
    return { candidate, isDuplicate };
  });
}
