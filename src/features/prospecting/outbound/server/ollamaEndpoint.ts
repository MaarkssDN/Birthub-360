const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';
const OLLAMA_ENDPOINT_ERROR = 'Endpoint Ollama não autorizado pela configuração do servidor.';

/** Artefato de cópia (fullwidth/zero-width) na env do operador casa a forma limpa. */
export function cleanOllamaCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function normalizeBaseUrl(value: unknown): string {
  const cleaned = cleanOllamaCopyText(value);
  if (!cleaned) {
    throw new Error(OLLAMA_ENDPOINT_ERROR);
  }
  let url: URL;
  try {
    url = new URL(cleaned);
  } catch {
    throw new Error(OLLAMA_ENDPOINT_ERROR);
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(OLLAMA_ENDPOINT_ERROR);
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}

/**
 * Ollama pode ser auto-hospedado. Somente a configuração do operador escolhe o
 * destino final, comum à instância, sem redirecionamentos no transporte.
 * Os campos de URL no payload legado são ignorados.
 */
export function buildOllamaEndpoint(path: 'api/tags' | 'api/chat'): string {
  const base = normalizeBaseUrl(
    cleanOllamaCopyText(process.env.OLLAMA_BASE_URL) ||
      cleanOllamaCopyText(process.env.OLLAMA_HOST) ||
      DEFAULT_OLLAMA_BASE_URL,
  );
  return `${base}/${path}`;
}
