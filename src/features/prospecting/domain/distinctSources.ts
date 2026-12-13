/**
 * Fontes distintas puras dos candidatos, ordenadas. Fonte ausente ou
 * vazia não vira opção; grafia original preservada (trim apenas).
 */
export function distinctSources<T extends { source?: string | null }>(candidates: T[]): string[] {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const source = candidate.source?.trim();
    if (source) seen.add(source);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}
