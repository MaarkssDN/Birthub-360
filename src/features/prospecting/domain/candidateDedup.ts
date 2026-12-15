/**
 * Deduplicação de candidatos de prospecção por chave forte: CNPJ válido
 * primeiro, depois domínio do site. Mantém o primeiro de cada chave e
 * reporta os descartados com o motivo — nunca some candidato em silêncio.
 */

export interface DedupCandidate {
  cnpjs?: string[];
  website?: string;
}

export interface DedupResult<T> {
  kept: T[];
  dropped: Array<{ candidate: T; key: string; reason: string }>;
}

function domainOf(website?: string): string | undefined {
  if (!website) return undefined;
  try {
    return new URL(website).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

export function dedupeCandidates<T extends DedupCandidate>(candidates: T[]): DedupResult<T> {
  const seen = new Map<string, string>();
  const kept: T[] = [];
  const dropped: DedupResult<T>['dropped'] = [];

  for (const candidate of candidates) {
    const cnpj = candidate.cnpjs?.[0]?.replace(/\D/g, '');
    const domain = domainOf(candidate.website);
    const keys: Array<[string, string]> = [];
    if (cnpj) keys.push([`cnpj:${cnpj}`, 'CNPJ já visto']);
    if (domain) keys.push([`dominio:${domain}`, 'domínio já visto']);

    const clash = keys.find(([key]) => seen.has(key));
    if (clash) {
      dropped.push({ candidate, key: clash[0], reason: clash[1] });
      continue;
    }
    for (const [key, reason] of keys) seen.set(key, reason);
    kept.push(candidate);
  }

  return { kept, dropped };
}
