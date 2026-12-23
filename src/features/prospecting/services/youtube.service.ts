import { fetchWithProviderRetry } from '../../../lib/enrichment/providerFetch.js';
import { sanitizeProviderError } from '../../../lib/enrichment/sanitizeProviderError.js';
import { logger } from '../../../lib/logger.js';
import { buildProviderCacheKey, withProviderCache } from './providerCache.js';

/**
 * YouTube oEmbed (endpoint público oficial, sem chave de API) — devolve metadados de UM vídeo já
 * conhecido (título, canal, thumbnail). Diferente de Google Places/Apollo/Hunter, isto NÃO é uma
 * busca por palavra-chave: a Data API v3 do YouTube (que faz busca por termo) exige uma chave
 * própria (YOUTUBE_API_KEY), fora do escopo "sem chave" desta ferramenta — ver
 * NotConfiguredBanner/comentário em YoutubeTool.tsx. Documentado aqui em vez de simulado com
 * scraping de HTML (frágil, contra os termos de uso, e quebraria sem aviso).
 */

const YOUTUBE_OEMBED_URL = 'https://www.youtube.com/oembed';

/**
 * Artefato de cópia (planilha/PDF/página): URL/query coladas em largura total ou com
 * caractere invisível ("ｈｔｔｐｓ://www.youtube.com/...", "São\u200b Paulo") não casam
 * o host real nem a busca, e só-invisível passava no `trim()` gastando rede numa
 * consulta fantasma. NFKC dobra fullwidth/NBSP e zero-width/BOM/hífen suave saem —
 * nenhum faz parte de URL, nome ou telefone reais; caixa e acento são preservados.
 * Só-invisível vale ausente.
 */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .trim();
}

export interface YoutubeVideoInfo {
  title: string;
  authorName: string;
  authorUrl: string;
  thumbnailUrl: string;
  videoUrl: string;
}

interface YoutubeOEmbedResponse {
  title?: string;
  author_name?: string;
  author_url?: string;
  thumbnail_url?: string;
}

function isYoutubeUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return /(^|\.)(youtube\.com|youtu\.be)$/i.test(hostname);
  } catch {
    return false;
  }
}

export async function getYoutubeVideoInfo(
  url: string,
): Promise<{ info: YoutubeVideoInfo | null; error?: string }> {
  const trimmed = cleanCopyText(url);
  if (!trimmed) return { info: null };
  if (!isYoutubeUrl(trimmed)) {
    return { info: null, error: 'Informe uma URL do YouTube (youtube.com ou youtu.be).' };
  }

  const cacheKey = buildProviderCacheKey('youtube', 'oembed', { url: trimmed });
  return withProviderCache(cacheKey, () => getYoutubeVideoInfoUncached(trimmed), {
    shouldCache: (result) => !result.error,
  });
}

async function getYoutubeVideoInfoUncached(
  url: string,
): Promise<{ info: YoutubeVideoInfo | null; error?: string }> {
  try {
    const params = new URLSearchParams({ url, format: 'json' });
    const res = await fetchWithProviderRetry(
      `${YOUTUBE_OEMBED_URL}?${params.toString()}`,
      {},
      { timeoutMs: 8_000, providerName: 'YouTube-oEmbed', allowedHosts: ['www.youtube.com'] },
    );
    if (!res.ok) {
      if (res.status === 404 || res.status === 401) {
        return { info: null, error: 'Vídeo não encontrado, privado ou removido.' };
      }
      const text = await res.text().catch(() => '');
      return {
        info: null,
        error: `YouTube oEmbed respondeu ${res.status}: ${sanitizeProviderError(text)}`,
      };
    }
    const data = (await res.json()) as YoutubeOEmbedResponse;
    if (!data || typeof data !== 'object' || typeof data.title !== 'string' || !data.title) {
      return { info: null, error: 'Resposta do YouTube sem título — tente outro link.' };
    }
    // URLs do payload só https — nunca repassar esquema executável à UI.
    const httpsOrEmpty = (value: unknown): string => {
      if (typeof value !== 'string') return '';
      try {
        return new URL(value).protocol === 'https:' ? value : '';
      } catch {
        return '';
      }
    };
    return {
      info: {
        title: data.title.slice(0, 300),
        authorName: typeof data.author_name === 'string' ? data.author_name.slice(0, 200) : '',
        authorUrl: httpsOrEmpty(data.author_url),
        thumbnailUrl: httpsOrEmpty(data.thumbnail_url),
    const title = cleanCopyText(data.title);
    if (!title) return { info: null, error: 'Resposta do YouTube sem título — tente outro link.' };
        title,
        authorName: cleanCopyText(data.author_name),
        authorUrl: cleanCopyText(data.author_url),
        thumbnailUrl: cleanCopyText(data.thumbnail_url),
        videoUrl: url,
      },
    };
  } catch (error: any) {
    logger.error({ err: error, url }, 'Error querying YouTube oEmbed');
    return {
      info: null,
      error: error instanceof Error ? error.message : 'Falha ao consultar o YouTube',
    };
  }
}
