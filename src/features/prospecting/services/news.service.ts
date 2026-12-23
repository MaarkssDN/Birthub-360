import { fetchWithTimeout } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';

const GDELT_DOC_API = 'https://api.gdeltproject.org/api/v2/doc/doc';

export interface NewsMention {
  title: string;
  url: string;
  domain: string;
  seenAt: string;
}

interface GdeltArticle {
  title?: string;
  url?: string;
  domain?: string;
  seendate?: string;
}

interface GdeltDocResponse {
  articles?: GdeltArticle[];
}

/** Cópia de PDF/planilha/página: NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave saem — nome/consulta/título/url/domínio/data em
 * variante casam a forma limpa; só-invisível vale como ausente. */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

/** Menções limpas: título/url só-invisíveis fora, mesmo artigo nas duas
 * grafias uma vez só (chave = url limpa). */
function dedupeMentions(mentions: NewsMention[]): NewsMention[] {
  const seen = new Set<string>();
  return mentions.filter((mention) => {
    if (!mention.title || !mention.url || seen.has(mention.url)) return false;
    seen.add(mention.url);
    return true;
  });
}

/**
 * Busca notícias e fatos relevantes usando SearXNG (metabuscador open-source auto-hospedável).
 */
export async function searchSearXNG(query: string, maxRecords = 5): Promise<NewsMention[]> {
  const searxngUrl = cleanCopyText(process.env.SEARXNG_URL) || 'http://127.0.0.1:8080';
  const cleanQuery = cleanCopyText(query);
  if (!cleanQuery) return [];
  try {
    const params = new URLSearchParams({
      q: cleanQuery,
      format: 'json',
      language: 'pt-BR',
    });
    const res = await fetchWithTimeout(
      `${searxngUrl}/search?${params.toString()}`,
      { headers: { Accept: 'application/json' } },
      4_000,
      // Host vem de env var (decisão do operador, não de um request) — validamos contra o
      // próprio valor configurado, não uma lista fixa (instância auto-hospedada, endereço varia).
      [new URL(searxngUrl).hostname],
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    };
    return dedupeMentions(
      (Array.isArray(data?.results) ? data.results : []).map((r) => {
      (data.results || []).map((r) => {
        const url = cleanCopyText(r.url);
    return (Array.isArray(data?.results) ? data.results : [])
      .slice(0, maxRecords)
      .filter((r): r is { title: string; url: string } => Boolean(r.title && r.url))
      .map((r) => {
        let domain = 'searxng';
        try {
          domain = new URL(url).hostname;
        } catch {
          /* ignore */
        }
        return {
          title: cleanCopyText(r.title),
          url,
          domain,
          seenAt: new Date().toISOString(),
        };
      }),
    ).slice(0, maxRecords);
  } catch {
    return [];
  }
}

/**
 * Busca menções recentes da empresa na imprensa via SearXNG ou GDELT (índice global de notícias, gratuito,
 * sem chave, atualizado a cada 15min). `sourcelang:por` restringe a fontes em português — o
 * público-alvo é o mercado brasileiro.
 */
export async function searchCompanyNews(companyName: string): Promise<NewsMention[]> {
  const name = cleanCopyText(companyName);
  if (name.length < 5) return [];

  // Tenta primeiro a instância de metabusca SearXNG (se configurada / disponível). Sem termo de
  // vertical fixo: o ICP deixou de ser específico de transporte/logística (ver CLAUDE.md §1,
  // atualização 09/2026) — o produto hoje serve qualquer empresa com área comercial.
  if (cleanCopyText(process.env.SEARXNG_URL)) {
    const searxResults = await searchSearXNG(`"${name}" notícias`, 5);
    if (searxResults.length > 0) return searxResults;
  }

  const params = new URLSearchParams({
    query: `"${name}" sourcelang:por`,
    mode: 'artlist',
    format: 'json',
    maxrecords: '5',
    sort: 'hybridrel',
    timespan: '6m',
  });

  try {
    const res = await fetchWithTimeout(
      `${GDELT_DOC_API}?${params.toString()}`,
      { headers: { Accept: 'application/json' } },
      10_000,
      ['api.gdeltproject.org'],
    );

    if (!res.ok) {
      logger.error({ status: res.status, companyName: name }, 'GDELT news search error');
      return [];
    }

    // O GDELT devolve corpo vazio (não `{"articles":[]}`) quando não há nenhuma menção —
    // `JSON.parse('')` derrubaria o enriquecimento inteiro se não tratássemos isso antes.
    const text = await res.text();
    if (!text.trim()) return [];

    const data = JSON.parse(text) as GdeltDocResponse;
    return dedupeMentions(
      (Array.isArray(data?.articles) ? data.articles : [])
      (data.articles || [])
        .map((a) => ({
          title: cleanCopyText(a.title),
          url: cleanCopyText(a.url),
          domain: cleanCopyText(a.domain).toLowerCase(),
          seenAt: cleanCopyText(a.seendate),
        }))
        .filter((mention) => Boolean(mention.domain)),
    );
    return (Array.isArray(data?.articles) ? data.articles : [])
      .filter((a): a is Required<GdeltArticle> => Boolean(a.title && a.url && a.domain))
      .map((a) => ({
        title: a.title,
        url: a.url,
        domain: a.domain,
        seenAt: a.seendate || '',
      }));
  } catch (error: any) {
    logger.error({ err: error, companyName: name }, 'Error searching GDELT news');
    return [];
  }
}
