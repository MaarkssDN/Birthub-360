// Camada de resiliência para chamar a API REST de qualquer CRM: retry com
// backoff exponencial + jitter, classificação explícita de erro recuperável
// (rede, timeout, 429/limite de taxa, 5xx) vs. definitivo (401/403/token
// revogado, payload inválido), e circuit breaker por conexão — generalizado
// a partir do cliente Bitrix existente (que já tinha exatamente esta lógica,
// só que hardcoded para uma conexão Bitrix). Nenhum adapter de provedor
// precisa reimplementar isso — todos usam `resilientFetch`.

export interface ResilientFetchOptions {
  correlationId?: string;
  maxAttempts?: number;
  timeoutMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Chave do circuit breaker — normalmente o identificador da conexão (não o provedor inteiro),
   * para uma conexão quebrada de um tenant nunca derrubar outra conexão do mesmo provedor. */
  circuitKey?: string;
  /** Decide se um erro HTTP é definitivo (não vale retry) — default: 401/403/qualquer 4xx exceto 429. */
  isDefinitiveStatus?: (status: number) => boolean;
  logger?: {
    warn: (data: Record<string, unknown>, message: string) => void;
    error: (data: Record<string, unknown>, message: string) => void;
  };
}

export class TransientCrmError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly retryAfterMsHint?: number,
  ) {
    super(message);
    this.name = 'TransientCrmError';
  }
}

export class DefinitiveCrmError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly correlationId: string,
  ) {
    super(message);
    this.name = 'DefinitiveCrmError';
  }
}

export class CrmCircuitOpenError extends Error {
  constructor() {
    super('Este CRM está temporariamente indisponível para esta conexão (falhas consecutivas recentes) — novas tentativas serão retomadas automaticamente após o período de resfriamento.');
    this.name = 'CrmCircuitOpenError';
  }
}

const consoleLogger = {
  warn: (data: Record<string, unknown>, message: string) => console.warn(message, data),
  error: (data: Record<string, unknown>, message: string) => console.error(message, data),
};

function defaultIsDefinitiveStatus(status: number): boolean {
  return status === 401 || status === 403;
}

function backoffDelayMs(attempt: number, base: number, max: number): number {
  const exp = Math.min(base * 2 ** (attempt - 1), max);
  // Jitter de até 25% — evita que múltiplas conexões/organizações reintentem no mesmo instante.
  return exp + Math.random() * exp * 0.25;
}

function retryAfterMs(response: Response): number | null {
  const header = response.headers.get('retry-after');
  if (!header) return null;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Circuit breaker: Map em memória, por processo, chaveado por `circuitKey` (normalmente a
// conexão). Depois de N falhas consecutivas, abre por um cooldown — toda chamada seguinte falha
// rápido (fail-fast) sem tentar rede, até o cooldown expirar.
interface CircuitState {
  consecutiveFailures: number;
  openUntil: number;
}
const circuitState = new Map<string, CircuitState>();

const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_COOLDOWN_MS = 60_000;

function isCircuitOpen(key: string): boolean {
  const state = circuitState.get(key);
  return !!state && Date.now() < state.openUntil;
}

function recordCircuitSuccess(key: string): void {
  circuitState.delete(key);
}

function recordCircuitFailure(key: string, logger: typeof consoleLogger): void {
  const state = circuitState.get(key) ?? { consecutiveFailures: 0, openUntil: 0 };
  state.consecutiveFailures += 1;
  if (state.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
    state.openUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
    logger.error({ key, consecutiveFailures: state.consecutiveFailures }, '[crm] Circuit breaker ABERTO para esta conexão');
  }
  circuitState.set(key, state);
}

/** Só para testes: limpa o estado do circuit breaker entre casos. */
export function resetCrmCircuitBreakersForTests(): void {
  circuitState.clear();
}

/**
 * `fetch` com retry+backoff+jitter+circuit-breaker para a API REST de um CRM.
 * `parseError`, quando informado, extrai uma mensagem de erro do corpo da
 * resposta (formato varia por provedor: `{error, error_description}` no
 * Bitrix, `{message}` na maioria dos SaaS modernos) — sem isso, a mensagem
 * genérica de status HTTP é usada.
 */
export async function resilientCrmFetch<T>(
  request: () => Promise<Response>,
  options: ResilientFetchOptions & { parseError?: (body: unknown) => string | undefined } = {},
): Promise<T> {
  const {
    maxAttempts = 4,
    baseBackoffMs = 500,
    maxBackoffMs = 8_000,
    circuitKey,
    isDefinitiveStatus = defaultIsDefinitiveStatus,
    logger = consoleLogger,
    parseError,
  } = options;
  const correlationId = options.correlationId ?? crypto.randomUUID();

  if (circuitKey && isCircuitOpen(circuitKey)) {
    logger.warn({ correlationId, circuitKey }, '[crm] Circuit breaker aberto — falhando rápido sem chamar a rede');
    throw new CrmCircuitOpenError();
  }

  let lastError: TransientCrmError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await request();

      if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
        throw new TransientCrmError(`CRM respondeu ${response.status}`, response.status, retryAfterMs(response) ?? undefined);
      }
      if (isDefinitiveStatus(response.status)) {
        throw new DefinitiveCrmError(`CRM respondeu ${response.status} (autenticação/permissão)`, response.status, correlationId);
      }

      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = parseError?.(body) ?? `CRM respondeu erro (HTTP ${response.status})`;
        throw new DefinitiveCrmError(message, response.status, correlationId);
      }
      const errorMessage = parseError?.(body);
      if (errorMessage) {
        throw new DefinitiveCrmError(errorMessage, 400, correlationId);
      }

      if (circuitKey) recordCircuitSuccess(circuitKey);
      return body as T;
    } catch (err) {
      if (err instanceof DefinitiveCrmError) {
        logger.warn({ correlationId, statusCode: err.statusCode, attempt }, '[crm] Erro definitivo — não será retentado');
        if (circuitKey && (err.statusCode === 401 || err.statusCode === 403)) recordCircuitFailure(circuitKey, logger);
        throw err;
      }
      if (!(err instanceof TransientCrmError)) throw err; // erro inesperado (bug de código) — propaga cru

      lastError = err;
      if (attempt === maxAttempts) break;
      const delay = err.retryAfterMsHint ?? backoffDelayMs(attempt, baseBackoffMs, maxBackoffMs);
      logger.warn({ correlationId, statusCode: err.statusCode, attempt, maxAttempts, delayMs: Math.round(delay) }, '[crm] Falha recuperável — retentando');
      await sleep(delay);
    }
  }

  if (circuitKey) recordCircuitFailure(circuitKey, logger);
  logger.error({ correlationId, statusCode: lastError?.statusCode }, '[crm] Chamada falhou após todas as tentativas');
  throw lastError;
}
