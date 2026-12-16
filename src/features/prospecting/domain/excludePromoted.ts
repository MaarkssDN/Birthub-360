/**
 * Exclusão pura de candidatos já promovidos (por CNPJ de 14 dígitos).
 * Candidato sem CNPJ válido nunca é excluído por engano; conjunto
 * vazio devolve a lista intacta.
 */
function digits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

export function excludePromoted<T extends { cnpj?: string | null }>(
  candidates: T[],
  promotedCnpjs: string[] | null | undefined,
): T[] {
  const promoted = new Set(
    (promotedCnpjs ?? []).map(digits).filter((cnpj) => cnpj.length === 14),
  );
  if (promoted.size === 0) return [...candidates];
  return candidates.filter((candidate) => {
    const cnpj = digits(candidate.cnpj);
    return cnpj.length !== 14 || !promoted.has(cnpj);
  });
}
