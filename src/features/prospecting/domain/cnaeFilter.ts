/**
 * Filtro puro de candidatos por CNAE (código exato de 7 dígitos ou
 * prefixo de divisão de 2 dígitos). Sem CNAE válido no filtro = sem
 * filtro; candidato sem CNAE válido fica fora quando há filtro.
 */
function digits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

export function filterByCnae<T extends { cnae?: string | null }>(
  candidates: T[],
  cnaes: string[] | null | undefined,
): T[] {
  const wanted = (cnaes ?? []).map(digits).filter((code) => code.length === 2 || code.length === 7);
  if (wanted.length === 0) return [...candidates];
  return candidates.filter((candidate) => {
    const code = digits(candidate.cnae);
    if (code.length !== 7) return false;
    return wanted.some((item) => (item.length === 7 ? code === item : code.startsWith(item)));
  });
}
