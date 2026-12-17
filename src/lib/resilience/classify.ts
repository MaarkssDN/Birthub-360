/**
 * Classificação de erro para retry (Agente 24 — Ivo).
 *
 * Retry de erro permanente desperdiça fila e pode duplicar efeito; não
 * retentar erro transitório perde trabalho. Regra conservadora:
 * - Transitório: timeout, rede (ECONNRESET/ETIMEDOUT/EAI_AGAIN…), HTTP
 *   408/409/425/429 e 5xx.
 * - Permanente: demais 4xx, validação/autenticação explícitas.
 * - Desconhecido: transitório (o teto de tentativas do withRetry protege),
 *   exceto AbortError, que nunca é retentado.
 */

const TRANSIENT_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

export function isRetryableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return true;
  const err = error as { name?: string; code?: string; status?: number; statusCode?: number };
  if (err.name === 'AbortError') return false;
  if (err.code && TRANSIENT_CODES.has(err.code)) return true;

  const status = err.status ?? err.statusCode;
  if (typeof status === 'number') {
    if (status === 408 || status === 409 || status === 425 || status === 429) return true;
    if (status >= 500 && status <= 599) return true;
    if (status >= 400 && status <= 499) return false;
  }
  return true;
}

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Operação excedeu o timeout de ${ms}ms`);
    this.name = 'TimeoutError';
  }
}

/**
 * Timeout obrigatório para chamada externa: sem ele, um provedor pendurado
 * segura worker/conexão indefinidamente e anula retry/backoff. O timer é
 * sempre limpo; timeout inválido cai num default seguro, nunca em "sem timeout".
 */
export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : 30_000;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new TimeoutError(ms));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Retry-After do provedor (429/503) como piso do backoff, com teto duro:
 * ignorar o header martela um provedor já saturado; obedecer sem teto
 * pendura o worker por horas. Aceita segundos, ms explícito ou HTTP-date.
 */
export function retryAfterMs(error: unknown, now: Date = new Date()): number | null {
  if (!error || typeof error !== 'object') return null;
  const err = error as {
    retryAfterMs?: number;
    retryAfter?: number | string;
    headers?: Record<string, string | undefined> | { get?: (name: string) => string | null };
  };
  const cap = 5 * 60_000;
  const clamp = (ms: number) =>
    Number.isFinite(ms) && ms > 0 ? Math.min(cap, Math.floor(ms)) : null;

  if (typeof err.retryAfterMs === 'number') return clamp(err.retryAfterMs);
  let raw: number | string | null | undefined = err.retryAfter;
  if (raw === undefined && err.headers) {
    raw =
      typeof (err.headers as { get?: unknown }).get === 'function'
        ? (err.headers as { get: (n: string) => string | null }).get('retry-after')
        : (err.headers as Record<string, string | undefined>)['retry-after'];
  }
  if (typeof raw === 'number') return clamp(raw * 1000);
  if (typeof raw === 'string' && raw.trim()) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) return clamp(seconds * 1000);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return clamp(date - now.getTime());
  }
  return null;
}
