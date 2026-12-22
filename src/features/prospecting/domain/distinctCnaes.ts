/**
 * CNAEs distintos puros dos candidatos (7 digitos, ordenados).
 * CNAE ausente ou inválido não vira opção de filtro.
 */
export function distinctCnaes<T extends { cnae?: string | null }>(candidates: T[]): string[] {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const digits = (candidate.cnae ?? '').replace(/\D/g, '');
    if (digits.length === 7) seen.add(digits);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}
