// Validação de CNPJ com o algoritmo oficial de dígitos verificadores (Receita Federal).
//
// A implementação real mora em src/lib/cnpj.ts (Onda 43) — promovida pra lá porque
// `src/features/companies/` e `src/lib/zod.ts` também precisam normalizar CNPJ, e importar deste
// arquivo (dentro de `prospecting/`) violaria `no-cross-feature-imports`
// (.dependency-cruiser.cjs). Reexportado aqui para não quebrar os imports já existentes que
// apontam para `prospecting/services/cnpj.util`.
export { formatCnpj, isValidCnpj, sanitizeCnpj, toDeterministicCnpj } from '../../../lib/cnpj.js';

import { isValidCnpj, sanitizeCnpj } from '../../../lib/cnpj.js';
import { fetchWithTimeout } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';

const DUCKDUCKGO_HTML_HOST = 'html.duckduckgo.com';
const DUCKDUCKGO_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0';

/**
 * Busca CNPJs candidatos na web pelo nome da empresa — via scraping do HTML de busca do
 * DuckDuckGo (sem chave/API oficial). Chamada para praticamente todo candidato de
 * Google Places/Nominatim em toda busca de descoberta, então uma falha sistemática aqui
 * (DuckDuckGo bloqueando o scraper, mudança de markup) afeta volume alto — por isso falhas
 * são logadas com o erro real em vez de só devolver vazio. O contrato de retorno (nunca
 * lança, `[]` em qualquer cenário de falha) não muda.
 * `fetchWithTimeout` (em vez do `fetch` cru anterior) mantém o mesmo timeout de 6s e passa a
 * validar o host de destino, mesmo padrão já usado pelos demais providers deste domínio.
 *
 * ONDA-021 P0-02: esta função NÃO decide mais qual CNPJ pertence à empresa — só extrai
 * candidatos validados. A decisão (com verificação de identidade na BrasilAPI) está em
 * `enrichment/cnpjDiscovery.ts#discoverCnpjByName`, que retorna um estado explícito.
 */
const CNPJ_FORMATTED_RE = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g;

/**
 * Extrai TODOS os CNPJs plausíveis do HTML de resultados de busca — não só o primeiro.
 * ONDA-021 P0-02: a versão anterior (`discoverCnpjByName`) devolvia o primeiro match do
 * regex, sem verificar se o CNPJ pertencia à empresa buscada — uma empresa errada podia ser
 * gravada como "confirmada". A orquestração com verificação de identidade vive em
 * `enrichment/cnpjDiscovery.ts` (que também chama a BrasilAPI para conferir razão social).
 *
 * Retorna lista deduplicada e validada por `isValidCnpj` (dígito verificador oficial) —
 * formatação pontuada preservada, mesmo formato que `fetchCnpjData`/`formatCnpj` esperam.
 */
const MAX_CNPJ_CANDIDATES = 10;

// Cópia de PDF/planilha/página traz nome e CNPJ em largura total ou com
// zero-width/BOM/hífen suave: nome só-invisível não é consulta, nome copiado
// busca a forma limpa e CNPJ fullwidth no HTML casa o regex pontuado.
function cleanCopyText(value?: string | null): string {
  return (value || '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

export async function extractCnpjCandidatesByName(companyName: string): Promise<string[]> {
  const name = cleanCopyText(companyName).slice(0, 200);
  if (!name) return [];
  try {
    const q = encodeURIComponent(`${name} cnpj`);
    const url = `https://${DUCKDUCKGO_HTML_HOST}/html/?q=${q}`;
    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': DUCKDUCKGO_USER_AGENT } },
      6000,
      [DUCKDUCKGO_HTML_HOST],
    );
    if (!res.ok) {
      logger.warn(
        { status: res.status, companyName: name },
        'extractCnpjCandidatesByName: DuckDuckGo respondeu erro ao buscar CNPJ por nome',
      );
      return [];
    }
    const html = cleanCopyText(await res.text());
    const seen = new Set<string>();
    const candidates: string[] = [];
    for (const match of html.matchAll(CNPJ_FORMATTED_RE)) {
      const formatted = match[0];
      // Dedup por forma normalizada — o mesmo CNPJ pode aparecer pontuado e sem pontuação
      // (ou em variantes de separador) em resultados diferentes da mesma página.
      const digits = sanitizeCnpj(formatted);
      if (seen.has(digits)) continue;
      if (!isValidCnpj(formatted)) continue;
      seen.add(digits);
      candidates.push(formatted);
      // Teto: cada candidato vira chamada BrasilAPI downstream; página com dezenas de
      // CNPJs não pode gerar dezenas de verificações por candidato de descoberta.
      if (candidates.length >= MAX_CNPJ_CANDIDATES) break;
    }
    return candidates;
  } catch (error: any) {
    logger.warn(
      { err: error, companyName: name },
      'extractCnpjCandidatesByName: falha ao buscar CNPJ por nome via DuckDuckGo',
    );
    return [];
  }
}
