// Gap de auditoria (05 — Prospecção): antes deste módulo só existia rate limit genérico de rota
// HTTP (`/api`, ver src/bootstrap/rateLimiters.ts) — nenhum limite dedicado por PROVIDER externo
// de prospecção. `fetchWithProviderRetry` (src/lib/enrichment/providerFetch.ts) já retenta 429/5xx
// com backoff+jitter, mas isso é REATIVO (só age depois que o provider já respondeu 429). Este
// módulo é PROATIVO: barra a chamada antes de sair, para não gastar uma tentativa/latência inteira
// só para descobrir que o provider já está no teto — e para não surpreender o provider com uma
// rajada que ele mesmo penaliza (alguns providers de fato reduzem cota temporariamente após rajadas
// repetidas de 429).
//
// Token bucket em memória, por processo, chaveado por provider ('apollo' | 'hunter'). Escolhido em
// vez de sliding window log por ser O(1) por checagem (sem precisar podar uma lista de timestamps)
// e por já ser o algoritmo mais comum para "N requisições por minuto" — o que a Apollo/Hunter
// documentam. Não é distribuído (cada processo Node tem seu próprio bucket) — aceitável aqui porque
// o teto real é definido pelo PLANO contratado do provider (por API key, não por processo), então
// múltiplos processos web sem coordenação ainda reduzem o risco de estourar o teto do provider
// comparado a nenhum limite; um limite 100% preciso exigiria um contador compartilhado (Redis,
// como o cache em providerCache.ts), o que pode ser considerado depois se o volume real justificar.

export type ProspectingRateLimitedProvider = 'apollo' | 'hunter' | 'github';

interface TokenBucket {
  tokens: number;
  lastRefillMs: number;
}

const buckets = new Map<string, TokenBucket>();

/** Artefato de cópia (PDF/planilha/página): fullwidth dobra via NFKC, invisível sai. */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Número textual em variante ('５', '０,５') casa o valor limpo; só-invisível é NaN. */
function cleanNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const cleaned = cleanCopyText(value).replace(/\s/g, '');
  if (!cleaned) return NaN;
  return Number(cleaned.includes('.') ? cleaned : cleaned.replace(',', '.'));
}

/**
 * Provider em variante ('ａｐｏｌｌｏ' + BOM) é o mesmo provider: sem limpar, ganhava bucket
 * novo e furava o teto na mesma rajada. Desconhecido/só-invisível mantém a forma limpa como
 * chave própria — nunca passe livre (ver fallback em `getRateLimitPerMinute`).
 */
function cleanProvider(provider: ProspectingRateLimitedProvider): string {
  return cleanCopyText(provider).toLowerCase();
}

/**
 * Defaults conservadores, usados só quando a env var específica do provider não está setada (ou
 * está inválida). Nenhum dos dois providers publica um teto único universal por minuto (varia por
 * plano/endpoint) — estes números ficam abaixo do que planos básicos costumam suportar, para nunca
 * ser o motivo de um 429 real; ajuste via APOLLO_RATE_LIMIT_PER_MINUTE / HUNTER_RATE_LIMIT_PER_MINUTE
 * para o teto real contratado do tenant.
 */
export const DEFAULT_RATE_LIMIT_PER_MINUTE: Record<ProspectingRateLimitedProvider, number> = {
  // Apollo: planos pagos básicos costumam suportar ~50-60 req/min por endpoint na prática
  // (não há um número único documentado publicamente para todos os planos/endpoints).
  apollo: 50,
  // Hunter.io: o teto real do plano é por cota MENSAL, não por minuto — este número é só uma
  // proteção contra rajada local, bem abaixo de qualquer teto de burst documentado.
  hunter: 30,
  // GitHub Search API (não autenticada): teto público documentado é 10 req/min por IP — bem mais
  // baixo que os 60/h do restante da API REST (https://docs.github.com/en/rest/using-the-rest-api/
  // rate-limits-for-the-rest-api). 8/min fica abaixo desse teto para nunca ser o motivo de um 403
  // de rate limit real quando múltiplos usuários usam a ferramenta ao mesmo tempo.
  github: 8,
};

function envVarNameFor(provider: string): string | null {
  if (provider === 'apollo') return 'APOLLO_RATE_LIMIT_PER_MINUTE';
  if (provider === 'hunter') return 'HUNTER_RATE_LIMIT_PER_MINUTE';
  if (provider === 'github') return 'GITHUB_RATE_LIMIT_PER_MINUTE';
  return null;
}

/** Chave de env colada em variante ('ＧＩＴＨＵＢ＿…') casa a chave limpa; exata vence. */
function readEnvironmentValue(environment: NodeJS.ProcessEnv, name: string): string | undefined {
  if (environment[name] != null) return environment[name];
  for (const [key, value] of Object.entries(environment)) {
    if (value != null && cleanCopyText(key).toUpperCase() === name) return value;
  }
  return undefined;
}

/** Lê o limite configurado (env) para o provider, com fallback ao default documentado acima. */
export function getRateLimitPerMinute(
  provider: ProspectingRateLimitedProvider,
  environment: NodeJS.ProcessEnv = process.env,
): number {
  const clean = cleanProvider(provider);
  const envName = envVarNameFor(clean);
  const raw = envName ? readEnvironmentValue(environment, envName) : undefined;
  const parsed = raw != null ? cleanNumber(raw) : NaN;
  // Teto alto evita env errada desligar a proteção; limite fracionário > 0
  // (< 1/min) é seguro porque tryConsumeToken garante capacidade mínima de 1 token.
  if (Number.isFinite(parsed) && parsed > 0) return Math.min(parsed, 10_000);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  // Provider desconhecido/só-invisível: antes o default era `undefined` e o limite não
  // finito desligava o bucket (passe livre). Cai no teto mais restritivo documentado.
  return (
    DEFAULT_RATE_LIMIT_PER_MINUTE[clean as ProspectingRateLimitedProvider] ??
    DEFAULT_RATE_LIMIT_PER_MINUTE.github
  );
  const raw = environment[envVarNameFor(provider)];
  const parsed = raw != null ? Number(raw) : NaN;
  // Limite fracionário < 1/min travaria o bucket para sempre (capacidade < 1 token
  // nunca libera chamada); teto alto evita env errada desligar a proteção.
  if (Number.isFinite(parsed) && parsed >= 1) return Math.min(Math.floor(parsed), 10_000);
  return DEFAULT_RATE_LIMIT_PER_MINUTE[provider];
}

export interface TokenBucketResult {
  allowed: boolean;
  /** Só preenchido quando `allowed` é false — quanto falta (ms) até haver um token disponível. */
  retryAfterMs: number;
}

/**
 * Núcleo puro e testável do token bucket: recebe `now` explicitamente (mesmo padrão de
 * `computeBackoffDelayMs`/`isEnrichmentFresh` já usados neste domínio) em vez de ler `Date.now()`
 * direto, para os testes não dependerem de fake timers reais.
 *
 * `limitPerMinute <= 0` ou não finito desativa o limite (sempre permite) — proteção contra uma env
 * var mal configurada derrubar 100% das chamadas a um provider.
 */
export function tryConsumeToken(
  bucket: TokenBucket | undefined,
  limitPerMinute: number,
  now: number,
): { bucket: TokenBucket; result: TokenBucketResult } {
  // Limite/now textuais em variante ('２') casam o valor limpo — antes `Number.isFinite`
  // reprovava a string e o limite desligava inteiro (fail-open). NaN numérico segue
  // desligando, como documentado acima.
  const limit = cleanNumber(limitPerMinute);
  const nowMs = cleanNumber(now);
  const at = Number.isFinite(nowMs) ? nowMs : 0;
  if (!Number.isFinite(limit) || limit <= 0) {
    return {
      bucket: bucket ?? { tokens: 0, lastRefillMs: at },
      result: { allowed: true, retryAfterMs: 0 },
    };
  }
  limitPerMinute = limit;
  now = at;

  // Capacidade mínima de 1 token: limite fracionário < 1/min (ex.: env "0.5" = 1 chamada a
  // cada 2 min) com capacidade = limite nunca acumularia 1 token inteiro e bloquearia 100%
  // das chamadas para sempre, com retryAfterMs prometendo liberação que nunca chega. A taxa
  // de reposição segue o limite configurado — só o burst mínimo é 1.
  const capacity = Math.max(1, limitPerMinute);
  const refillPerMs = limitPerMinute / 60_000;

  const storedTokens = bucket ? cleanNumber(bucket.tokens) : NaN;
  const storedRefill = bucket ? cleanNumber(bucket.lastRefillMs) : NaN;
  const current: TokenBucket = bucket
    ? {
        tokens: Number.isFinite(storedTokens) ? storedTokens : 0,
        lastRefillMs: Number.isFinite(storedRefill) ? storedRefill : now,
      }
    : { tokens: capacity, lastRefillMs: now };
  // Capacidade mínima de 1 token: limite fracionário (<1/min, ex. env 0.5)
  // com capacidade = limite nunca acumula 1 token e bloqueia para sempre.
  const current: TokenBucket = bucket ?? { tokens: capacity, lastRefillMs: now };
  if (!Number.isFinite(current.tokens)) current.tokens = capacity;
  // Relógio para trás (skew/NTP): não move lastRefillMs para trás, senão o
  // próximo refill conta o mesmo intervalo duas vezes.
  const elapsedMs = Math.max(0, now - current.lastRefillMs);
  current.tokens = Math.min(capacity, Math.max(0, current.tokens) + elapsedMs * refillPerMs);
  current.lastRefillMs = Math.max(current.lastRefillMs, now);

  if (current.tokens >= 1) {
    current.tokens -= 1;
    return { bucket: current, result: { allowed: true, retryAfterMs: 0 } };
  }

  const missingTokens = 1 - current.tokens;
  const retryAfterMs = Math.ceil(missingTokens / refillPerMs);
  return { bucket: current, result: { allowed: false, retryAfterMs } };
}

export interface ProviderRateLimitCheck {
  allowed: boolean;
  retryAfterMs: number;
  /** Mensagem pronta para devolver como `error` no mesmo formato que os services de
   * Apollo/Hunter já usam para qualquer outra falha de provider — nunca lança/derruba o
   * chamador, só sinaliza "não chame agora". */
  message?: string;
}

/**
 * Verifica (e consome, se permitido) uma vaga no bucket do `provider` antes de qualquer chamada de
 * rede real. Chame no início de toda função que dispara uma requisição faturável a Apollo/Hunter,
 * antes de `fetchWithProviderRetry` — nunca depois.
 */
export function checkProviderRateLimit(
  provider: ProspectingRateLimitedProvider,
  now: number = Date.now(),
  environment: NodeJS.ProcessEnv = process.env,
): ProviderRateLimitCheck {
  const clean = cleanProvider(provider);
  const limitPerMinute = getRateLimitPerMinute(provider, environment);
  const existing = buckets.get(clean);
  const { bucket, result } = tryConsumeToken(existing, limitPerMinute, now);
  buckets.set(clean, bucket);

  if (result.allowed) return { allowed: true, retryAfterMs: 0 };

  const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
  return {
    allowed: false,
    retryAfterMs: result.retryAfterMs,
    message: `Rate limit interno do provider ${clean || 'desconhecido'} excedido (${limitPerMinute}/min) — tente novamente em ~${seconds}s.`,
  };
}

/** Só para testes: limpa todos os buckets em memória (evita vazamento de estado entre casos). */
export function resetProviderRateLimitersForTests(): void {
  buckets.clear();
}
