// Wave 9 (CPI) — Cost, Cache e Resiliência.
//
// Objetivo do próprio pacote CPI: controlar custo, estabilidade e consumo de
// APIs, sem NUNCA deixar cache/retry/circuit breaker/budget virar um caminho
// de fabricação de dado. A regra central desta wave (e do projeto inteiro,
// desde a Wave 0) é:
//
//   Provider A falhou → Provider B (fallback real).
//   NUNCA Provider A falhou → inventar dado.
//
// Tudo aqui é infraestrutura em memória (por processo) — não depende de
// schema novo no Postgres (que não é versionado neste repositório, ver
// docs/CPI_BACKLOG.md). server/routes.ts é quem compõe estas peças com a
// lógica de negócio (chaves de cache por CNPJ/domínio, orçamento por
// execução de /prospect, fallback Apollo → Hunter).

import type { ProviderResult, ProviderResultStatus } from './search/providers/types.js';

/** Artefato de cópia (PDF/planilha/página): fullwidth dobra via NFKC, invisível sai. */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chave/provider em variante ('ａｐｏｌｌｏ' + BOM, 'ｃｎｐｊ：１２３') é a mesma identidade:
 * sem limpar, ganhava circuito/cache novo e furava o cooldown ou duplicava a chamada paga.
 * Só-invisível preserva a grafia original como identidade própria — nunca funde desconhecidos.
 */
function cleanIdentityKey(value: string): string {
  return cleanCopyText(value) || value;
}

function cleanProviderKey(provider: string): string {
  const cleaned = cleanCopyText(provider).toLowerCase();
  return cleaned || provider;
}

/** Número textual em variante ('５', '２,０') casa o valor limpo; só-invisível é NaN. */
function cleanNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const cleaned = cleanCopyText(value).replace(/\s/g, '');
  if (!cleaned) return NaN;
  return Number(cleaned.includes('.') ? cleaned : cleaned.replace(',', '.'));
}

/** Opção numérica textual em variante casa o valor; inválida mantém o default documentado. */
function cleanOption(value: unknown, fallback: number): number {
  const parsed = cleanNumber(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

// ---------------------------------------------------------------------------
// 1. Cache TTL em memória
// ---------------------------------------------------------------------------
// Cache de RESPOSTA DE REDE (evitar rechamar um provider) — conceito distinto
// do TTL de EVIDÊNCIA/NEGÓCIO em server/evidence.ts (que decide até quando um
// valor já persistido é considerado válido para exibição/scoring). Aqui só
// evitamos uma segunda chamada idêntica a um provider dentro da janela.

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cacheStore = new Map<string, CacheEntry<unknown>>();

// TTL diferenciado por tipo de dado, seguindo o padrão do próprio pacote CPI
// ("CNPJ/razão social → longo", "cargo executivo/e-mail → médio",
// "notícia/signal → curto"). Hoje só CNPJ (LONG_CADASTRAL) e Apollo
// (MEDIUM_CONTACT) têm um provider real integrado; SHORT_SIGNAL já existe
// para o caso "sem resposta útil ainda" (não bloquear novas tentativas por
// muito tempo) e para quando uma wave futura (ex: Wave 13 — sinais/notícias)
// precisar de um TTL curto.
export const CACHE_TTL_MS = {
  LONG_CADASTRAL: 7 * 24 * 60 * 60 * 1000, // 7 dias — CNPJ/razão social/CNAE oficiais
  MEDIUM_CONTACT: 6 * 60 * 60 * 1000, // 6 horas — cargo executivo / e-mail (Apollo)
  SHORT_SIGNAL: 15 * 60 * 1000, // 15 minutos — notícia/sinal, ou lookup sem resposta útil ainda
} as const;

/** Existe uma entrada de cache válida (não expirada) para esta chave agora? */
export function hasFreshCacheEntry(key: string): boolean {
  const hit = cacheStore.get(cleanIdentityKey(key));
  return Boolean(hit && hit.expiresAt > Date.now());
}

export function clearResilienceCache(): void {
  cacheStore.clear();
}

export function resilienceCacheSize(): number {
  return cacheStore.size;
}

/**
 * Executa `fn()` só se não houver um valor em cache ainda válido para `key`.
 * `ttl` pode ser um número fixo (ms) ou uma função do próprio resultado — útil
 * quando o TTL depende de o resultado ter vindo completo ou não (ex: CNPJ
 * localizado vs. não localizado ainda). `shouldCache` decide se o resultado
 * chega a ser guardado (por padrão, sempre); um resultado que não deve ser
 * cacheado (ex: um erro transitório que já foi tratado por retry/circuit
 * breaker antes de chegar aqui) simplesmente não é persistido no Map.
 */
export async function withCache<T>(
  key: string,
  ttl: number | ((value: T) => number),
  fn: () => Promise<T>,
  shouldCache: (value: T) => boolean = () => true,
): Promise<T> {
  const cleanKey = cleanIdentityKey(key);
  const now = Date.now();
  const hit = cacheStore.get(cleanKey);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }

  const value = await fn();

  if (shouldCache(value)) {
    const ttlMs = cleanOption(typeof ttl === 'function' ? ttl(value) : ttl, 0);
    cacheStore.set(cleanKey, { value, expiresAt: now + ttlMs });
  } else {
    cacheStore.delete(cleanKey);
  }

  return value;
}

// ---------------------------------------------------------------------------
// 2. Retry com exponential backoff + jitter
// ---------------------------------------------------------------------------
// REGRA ANTI-FABRICAÇÃO aplicada ao retry: só reexecuta a chamada real ao
// provider (nunca substitui por um valor inventado). 'not_found' e
// 'not_configured' são estados DEFINITIVOS (o provider respondeu com
// clareza, ou nem está configurado) — tentar de novo não muda o resultado e
// só desperdiça tempo/créditos. Só 'timeout'/'rate_limited'/'error' são
// tratados como transitórios.

const RETRYABLE_PROVIDER_STATUSES: ReadonlySet<ProviderResultStatus> = new Set([
  'timeout',
  'rate_limited',
  'error',
]);

export function isRetryableProviderStatus(status: ProviderResultStatus): boolean {
  // Status transitório em variante ('ｒａｔｅ＿ｌｉｍｉｔｅｄ') continua transitório;
  // definitivo em variante não vira transitório e só-invisível não casa nenhum dos dois.
  return RETRYABLE_PROVIDER_STATUSES.has(
    cleanCopyText(status).toLowerCase() as ProviderResultStatus,
  );
}

export interface RetryOptions {
  maxRetries?: number; // tentativas EXTRAS após a primeira (default 2 → até 3 tentativas no total)
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>; // injetável para testes rápidos (sem esperar de verdade)
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Reexecuta `fn()` enquanto `isRetryable(resultado)` for verdadeiro, até
 * `maxRetries` tentativas extras, com backoff exponencial + jitter entre
 * elas. Genérico o suficiente para qualquer resultado com um `status` —
 * `withProviderRetry` abaixo é o atalho para `ProviderResult` (Wave 4).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  isRetryable: (result: T) => boolean,
  opts: RetryOptions = {},
): Promise<T> {
  const maxRetries = Math.floor(cleanOption(opts.maxRetries, 2));
  const baseDelayMs = cleanOption(opts.baseDelayMs, 200);
  const maxDelayMs = cleanOption(opts.maxDelayMs, 2000);
  const sleep = opts.sleep ?? realSleep;

  let attempt = 0;
  let result = await fn();

  while (attempt < maxRetries && isRetryable(result)) {
    const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
    // Jitter: entre 50% e 100% do backoff calculado — evita que várias
    // chamadas falhando ao mesmo tempo reentrem em sincronia (thundering herd).
    const delay = backoff * (0.5 + Math.random() * 0.5);
    await sleep(delay);
    attempt++;
    result = await fn();
  }

  return result;
}

/** Atalho de `withRetry` para funções que devolvem `ProviderResult` (Wave 4). */
export async function withProviderRetry<T>(
  fn: () => Promise<ProviderResult<T>>,
  opts: RetryOptions = {},
): Promise<ProviderResult<T>> {
  return withRetry(fn, (result) => isRetryableProviderStatus(result.status), opts);
}

// ---------------------------------------------------------------------------
// 3. Circuit breaker por provider
// ---------------------------------------------------------------------------
// Depois de N falhas transitórias CONSECUTIVAS (janela lógica: contagem só
// zera com um sucesso ou um estado definitivo), o circuito abre e passa a
// devolver `buildTrippedResult()` sem sequer chamar `fn` — evita gastar
// tempo/créditos tentando um provider que está claramente fora do ar. Depois
// do cooldown, entra em half-open: UMA chamada real de teste (probe); se ela
// também falhar, reabre; se suceder, fecha e zera o contador.
//
// NUNCA fabrica um valor de sucesso quando o circuito está aberto —
// `buildTrippedResult` é responsabilidade do chamador e deve devolver um
// estado "provider indisponível agora" (equivalente a 'error'), nunca um
// dado inventado.

export type CircuitState = 'closed' | 'open' | 'half_open';

interface Circuit {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt?: number;
}

const circuits = new Map<string, Circuit>();

function getOrCreateCircuit(provider: string): Circuit {
  const key = cleanProviderKey(provider);
  let circuit = circuits.get(key);
  if (!circuit) {
    circuit = { state: 'closed', consecutiveFailures: 0 };
    circuits.set(key, circuit);
  }
  return circuit;
}

export function getCircuitState(provider: string): CircuitState {
  return getOrCreateCircuit(provider).state;
}

export function resetCircuit(provider: string): void {
  circuits.set(cleanProviderKey(provider), { state: 'closed', consecutiveFailures: 0 });
}

export function resetAllCircuits(): void {
  circuits.clear();
}

export interface CircuitBreakerOptions {
  failureThreshold?: number; // default: 3 falhas transitórias consecutivas
  cooldownMs?: number; // default: 30s
}

export interface CircuitBreakerOutcome<T> {
  result: T;
  circuitState: CircuitState;
  tripped: boolean; // true = circuito estava aberto; `fn` nem chegou a ser chamada
}

export async function withCircuitBreaker<T>(
  provider: string,
  fn: () => Promise<T>,
  buildTrippedResult: () => T,
  isFailure: (result: T) => boolean,
  opts: CircuitBreakerOptions = {},
): Promise<CircuitBreakerOutcome<T>> {
  const failureThreshold = Math.max(1, Math.floor(cleanOption(opts.failureThreshold, 3)));
  const cooldownMs = cleanOption(opts.cooldownMs, 30_000);
  const circuit = getOrCreateCircuit(provider);
  const now = Date.now();

  if (circuit.state === 'open') {
    if (circuit.openedAt !== undefined && now - circuit.openedAt >= cooldownMs) {
      circuit.state = 'half_open';
    } else {
      return { result: buildTrippedResult(), circuitState: 'open', tripped: true };
    }
  }

  const result = await fn();

  if (isFailure(result)) {
    circuit.consecutiveFailures++;
    // Em half-open, uma única falha do probe já reabre o circuito.
    if (circuit.state === 'half_open' || circuit.consecutiveFailures >= failureThreshold) {
      circuit.state = 'open';
      circuit.openedAt = now;
    }
  } else {
    circuit.state = 'closed';
    circuit.consecutiveFailures = 0;
    circuit.openedAt = undefined;
  }

  return { result, circuitState: circuit.state, tripped: false };
}

/**
 * Atalho de `withCircuitBreaker` para `ProviderResult`: o "resultado" de um
 * circuito aberto é sempre `status: 'error'` com uma mensagem explícita
 * (nunca `status: 'ok'` fabricado) — o restante do pipeline já sabe tratar
 * `error` sem inventar dado (regra desde a Wave 4).
 */
export async function withProviderCircuitBreaker<T>(
  provider: string,
  fn: () => Promise<ProviderResult<T>>,
  opts: CircuitBreakerOptions = {},
): Promise<ProviderResult<T>> {
  const cleanProvider = cleanProviderKey(provider);
  const { result } = await withCircuitBreaker<ProviderResult<T>>(
    cleanProvider,
    fn,
    () => ({
      status: 'error',
      source: cleanProvider,
      latencyMs: 0,
      errorMessage: `Circuito aberto para "${cleanProvider}" — falhas consecutivas recentes; chamada evitada durante o cooldown.`,
    }),
    (result) => isRetryableProviderStatus(result.status),
    opts,
  );
  return result;
}

// ---------------------------------------------------------------------------
// 4. Budget (request budget / credit budget / enrichment budget)
// ---------------------------------------------------------------------------
// Exemplo do próprio pacote CPI:
//   { "maxApiCalls": 100, "maxPaidCredits": 500, "maxEnrichments": 200 }
//
// Quando o orçamento de enriquecimento acaba, o pipeline PARA de chamar
// providers pagos (Apollo) — os leads restantes ficam sem decisor
// (`decision_makers: []`), que já é um estado válido e testado desde a
// Wave 0. Nunca inventamos um decisor para "aproveitar" um lead que ficou
// sem orçamento.

export interface SearchBudget {
  maxApiCalls: number;
  maxPaidCredits: number;
  maxEnrichments: number;
}

export const DEFAULT_SEARCH_BUDGET: SearchBudget = {
  maxApiCalls: 100,
  maxPaidCredits: 500,
  maxEnrichments: 200,
};

export interface BudgetUsage {
  apiCalls: number;
  paidCredits: number;
  enrichments: number;
}

export interface BudgetTracker {
  budget: SearchBudget;
  used: BudgetUsage;
}

export function createBudgetTracker(overrides?: Partial<SearchBudget>): BudgetTracker {
  // Teto textual em variante ('１') casa o valor pedido (zero explícito inclusive);
  // inválido/só-invisível mantém o default documentado — nunca NaN, que desligaria a
  // comparação e liberaria o gasto.
  const budget = { ...DEFAULT_SEARCH_BUDGET };
  if (overrides && typeof overrides === 'object') {
    const entries = Object.entries(overrides).sort(([a], [b]) =>
      a === cleanCopyText(a) ? 1 : b === cleanCopyText(b) ? -1 : 0,
    );
    for (const [key, value] of entries) {
      const field = cleanCopyText(key) as keyof SearchBudget;
      if (!(field in DEFAULT_SEARCH_BUDGET)) continue;
      const parsed = cleanNumber(value);
      if (Number.isFinite(parsed) && parsed >= 0) budget[field] = Math.floor(parsed);
    }
  }
  return {
    budget,
    used: { apiCalls: 0, paidCredits: 0, enrichments: 0 },
  };
}

/** Ainda há orçamento para mais uma chamada de enriquecimento (Apollo)? */
export function hasEnrichmentBudget(tracker: BudgetTracker): boolean {
  return (
    tracker.used.enrichments < tracker.budget.maxEnrichments &&
    tracker.used.apiCalls < tracker.budget.maxApiCalls &&
    tracker.used.paidCredits < tracker.budget.maxPaidCredits
  );
}

export function isBudgetExhausted(tracker: BudgetTracker): boolean {
  return !hasEnrichmentBudget(tracker);
}

/** Custo textual em variante casa o valor; inválido/negativo não envenena nem devolve orçamento. */
function cleanCost(value: unknown, fallback: number): number {
  const parsed = cleanNumber(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/** Registra uma chamada de API "comum" (ex: consulta de CNPJ, gratuita). */
export function recordApiCall(tracker: BudgetTracker, cost: { paidCredits?: number } = {}): void {
  tracker.used.apiCalls += 1;
  tracker.used.paidCredits += cleanCost(cost.paidCredits, 0);
}

/** Registra uma operação de enriquecimento (ex: Apollo) — paga por definição. */
export function recordEnrichment(
  tracker: BudgetTracker,
  cost: { apiCalls?: number; paidCredits?: number } = {},
): void {
  tracker.used.enrichments += 1;
  tracker.used.apiCalls += cleanCost(cost.apiCalls, 1);
  tracker.used.paidCredits += cleanCost(cost.paidCredits, 0);
}

/**
 * Lê um `budget` opcional do corpo da requisição (`POST /prospect`). Ignora
 * silenciosamente valores ausentes/inválidos (mantém o default daquele
 * campo) em vez de rejeitar a requisição — orçamento é uma proteção de
 * custo, não uma validação de negócio.
 */
export function parseSearchBudget(input: unknown): Partial<SearchBudget> | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Record<string, unknown>;
  const out: Partial<SearchBudget> = {};

  // Chave/valor em variante ('ｍａｘＰａｉｄＣｒｅｄｉｔｓ': '５') casa o teto pedido —
  // ignorar cairia no default frouxo. Chave exata vence a variante; só-invisível é inválido.
  const entries = Object.entries(raw).sort(([a], [b]) =>
    a === cleanCopyText(a) ? 1 : b === cleanCopyText(b) ? -1 : 0,
  );
  for (const [key, rawValue] of entries) {
    const field = cleanCopyText(key) as keyof SearchBudget;
    if (!['maxApiCalls', 'maxPaidCredits', 'maxEnrichments'].includes(field)) continue;
    const value = cleanNumber(rawValue);
    if (Number.isFinite(value) && value > 0) {
      out[field] = Math.floor(value);
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}
