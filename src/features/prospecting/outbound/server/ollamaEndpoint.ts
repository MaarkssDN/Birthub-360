const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';
const OLLAMA_ENDPOINT_ERROR = 'Endpoint Ollama não autorizado pela configuração do servidor.';

function normalizeBaseUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(OLLAMA_ENDPOINT_ERROR);
  }
  let url: URL;
  try {
    url = new URL(value.trim());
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
    process.env.OLLAMA_BASE_URL?.trim() ||
      process.env.OLLAMA_HOST?.trim() ||
      DEFAULT_OLLAMA_BASE_URL,
  );
  return `${base}/${path}`;
}
