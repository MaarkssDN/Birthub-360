// Gap de auditoria (05 — Prospecção): `enrichment.service.ts` já tem um cache de 24h em nível de
// Company inteira (`isEnrichmentFresh`/`ENRICHMENT_CACHE_TTL_HOURS`), mas nenhuma chamada
// INDIVIDUAL de decisor/pessoa (Apollo People Match/Search, Hunter Email Finder/Domain Search)
// tinha cache algum — duas buscas pelo mesmo domínio/pessoa no mesmo dia (ex: vendedor reabre a
// tela "Buscar Decisores" para o mesmo domínio, ou dois módulos diferentes pedem o mesmo lookup)
// batiam o provider pago duas vezes.
//
// Redis (`cacheConnection`, já exportado por src/lib/queue/redis.ts) é a opção preferida — sobrevive
// a restart do processo e é compartilhado entre todos os processos web, então o ganho de cache não
// depende de a segunda chamada cair no mesmo processo Node que atendeu a primeira. Quando Redis não
// está configurado (dev local sem REDIS_URL, ou instância caída), cai para uma LRU simples em
// memória por processo — pior (não compartilhada, não sobrevive a restart), mas ainda elimina o
// caso mais comum (mesmo processo, poucos minutos de intervalo) sem exigir Redis como dependência
// obrigatória para este ganho.

import { createHash } from 'node:crypto';
import { logger } from '../../../lib/logger.js';
import { cacheConnection, redisConfigured } from '../../../lib/queue/redis.js';
import { getTenantId } from '../../../lib/async-context.js';

// v2: o segmento de tenant (organizationId do requestContext) entrou na chave —
// na v1 o cache era global e um resultado pago de provider (Apollo/Hunter, com
// dados de contato) buscado pelo tenant A era servido a qualquer outro tenant
// (handoff onda-3/16-para-05-provider-cache-sem-tenant). Chaves antigas expiram
// sozinhas pelo TTL (1h).
const CACHE_KEY_PREFIX = 'prospecting:provider-cache:v2:';

// Chamadas sem tenant conhecido no requestContext (workers mal configurados,
// scripts, testes unitários) caem num bucket próprio 'no-tenant' — nunca no
// bucket de uma organização real, então não há como um tenant "herdar" cache
// de contexto anônimo nem vice-versa.
const NO_TENANT_CACHE_SEGMENT = 'no-tenant';

// TTL default: 1h. Escolhido (não os 24h já usados para Company inteira) porque este cache é POR
// CHAMADA INDIVIDUAL (um decisor, um domínio, uma combinação de critérios) — o ganho real que
// motiva este cache é a rajada de chamadas repetidas em MINUTOS (reabrir a mesma tela, dois módulos
// pedindo o mesmo lookup na mesma sessão de trabalho), não evitar reprocessar o mesmo dado dia
// inteiro. Um TTL de 24h aqui arriscaria servir um contato desatualizado (pessoa trocou de cargo/
// empresa) por bem mais tempo do que o cenário que motiva o cache. Configurável via
// PROSPECTING_PROVIDER_CACHE_TTL_SECONDS quando esse trade-off precisar mudar.
export const DEFAULT_PROVIDER_CACHE_TTL_SECONDS = 60 * 60; // 1h

const MAX_PROVIDER_CACHE_TTL_SECONDS = 24 * 60 * 60;

function clampTtlSeconds(ttlSeconds: number): number {
  // Teto de 24h: env/opção errada não pode transformar cache de contato em
  // retenção longa de dado pessoal de provider.
  return Math.min(Math.max(Math.floor(ttlSeconds), 1), MAX_PROVIDER_CACHE_TTL_SECONDS);
}

function getConfiguredTtlSeconds(environment: NodeJS.ProcessEnv = process.env): number {
  const raw = environment.PROSPECTING_PROVIDER_CACHE_TTL_SECONDS;
  const parsed = raw != null ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0
    ? clampTtlSeconds(parsed)
    : DEFAULT_PROVIDER_CACHE_TTL_SECONDS;
}

/**
 * Limpeza de artefato de cópia (FIX-PROSPECCAO-46): cópia de PDF/planilha/página traz
 * domínio/nome/critério em largura total ou com zero-width — NFKC dobra fullwidth/NBSP
 * para ASCII e zero-width/BOM/hífen suave saem. Sem isso a mesma busca real gerava
 * chave distinta e o provider pago era chamado de novo dentro do TTL.
 */
function cleanCopyText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Normaliza um valor de parâmetro recursivamente: string limpa (só-invisível vale
 * como ausente/`null`), array item a item e objeto com chaves limpas e ordenadas —
 * critério aninhado copiado ou em outra ordem é a mesma busca real.
 */
function normalizeCacheValue(value: unknown): unknown {
  if (typeof value === 'string') {
    const cleaned = cleanCopyText(value);
    return cleaned === '' ? null : cleaned;
  }
  if (Array.isArray(value)) return value.map(normalizeCacheValue);
  if (value != null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, entryValue]) => [cleanCopyText(key), normalizeCacheValue(entryValue)] as const)
      .filter(([key]) => key !== '')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries);
  }
  return value ?? null;
}

/**
 * Limpeza de artefato de cópia (FIX-PROSPECCAO-46): cópia de PDF/planilha/página traz
 * domínio/nome/critério em largura total ou com zero-width — NFKC dobra fullwidth/NBSP
 * para ASCII e zero-width/BOM/hífen suave saem. Sem isso a mesma busca real gerava
 * chave distinta e o provider pago era chamado de novo dentro do TTL.
 */
function cleanCopyText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Normaliza um valor de parâmetro recursivamente: string limpa (só-invisível vale
 * como ausente/`null`), array item a item e objeto com chaves limpas e ordenadas —
 * critério aninhado copiado ou em outra ordem é a mesma busca real.
 */
function normalizeCacheValue(value: unknown): unknown {
  if (typeof value === 'string') {
    const cleaned = cleanCopyText(value);
    return cleaned === '' ? null : cleaned;
  }
  if (Array.isArray(value)) return value.map(normalizeCacheValue);
  if (value != null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, entryValue]) => [cleanCopyText(key), normalizeCacheValue(entryValue)] as const)
      .filter(([key]) => key !== '')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries);
  }
  return value ?? null;
}

/**
 * Normaliza (provider, operação, parâmetros) numa chave estável e determinística: ordena as chaves
 * do objeto e faz trim/lowercase de valores string, então `{domain:"Foo.com "}` e
 * `{domain:"foo.com"}` (mesma busca real, escrita diferente) colidem na mesma entrada de cache.
 */
export function buildProviderCacheKey(
  provider: string,
  operation: string,
  params: Record<string, unknown>,
): string {
  const normalized = Object.entries(normalizeCacheValue(params) as Record<string, unknown>)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join('&');
  // Tenant é segmento OBRIGATÓRIO da chave (mesmo padrão de
  // `semcache:{organizationId}:{hash}` do semanticCache e `ci:report:{org}:...`
  // do reportCache): sem ele, o resultado de um provider pago — que pode conter
  // dados de contato de uma pessoa — vazaria entre tenants via cache. Tenant
  // copiado em variante cai no bucket da org limpa; tenant só-invisível não é
  // org nenhuma e cai no bucket anônimo, nunca no de uma org real.
  const rawTenantId = getTenantId();
  const cleanedTenantId = rawTenantId != null ? cleanCopyText(rawTenantId) : '';
  const tenantId = cleanedTenantId === '' ? NO_TENANT_CACHE_SEGMENT : cleanedTenantId;
  // Parâmetros podem conter PII (nome/e-mail da pessoa buscada): a chave do Redis
  // guarda só o hash — quem lista chaves não lê quem foi consultado.
  const paramsHash = createHash('sha256').update(normalized).digest('hex').slice(0, 32);
  return `${CACHE_KEY_PREFIX}${tenantId}:${cleanCopyText(provider)}:${cleanCopyText(operation)}:${paramsHash}`;
  return `${CACHE_KEY_PREFIX}${tenantId}:${cleanCopyText(provider)}:${cleanCopyText(operation)}:${normalized}`;
  // dados de contato de uma pessoa — vazaria entre tenants via cache.
  const tenantId = getTenantId() ?? NO_TENANT_CACHE_SEGMENT;
  return `${CACHE_KEY_PREFIX}${tenantId}:${provider}:${operation}:${paramsHash}`;
}

// Fallback em memória — bounded (nunca cresce sem limite num processo de vida longa) e com
// eviction simples de "mais antigo inserido/lido" (ordem de iteração do Map, que o Map do JS
// preserva por inserção): não é uma LRU estrita por acesso, mas reordenar a chave a cada leitura
// (delete+set) já aproxima bastante o comportamento real de LRU sem precisar de uma lib nova.
const MEMORY_CACHE_MAX_ENTRIES = 500;
interface MemoryCacheEntry {
  value: unknown;
  expiresAtMs: number;
}
const memoryCache = new Map<string, MemoryCacheEntry>();

function memoryCacheGet<T>(key: string, now: number): T | undefined {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAtMs <= now) {
    memoryCache.delete(key);
    return undefined;
  }
  // Move para o fim da ordem de iteração (aproxima LRU-por-acesso).
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry.value as T;
}

function memoryCacheSet<T>(key: string, value: T, ttlMs: number, now: number): void {
  if (memoryCache.size >= MEMORY_CACHE_MAX_ENTRIES && !memoryCache.has(key)) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, { value, expiresAtMs: now + ttlMs });
}

/**
 * Só para testes: limpa o fallback em memória E, quando Redis está configurado (ex.: gate de CI,
 * que roda com REDIS_URL real — diferente de rodar `vitest` sem `.env.test`, onde `redisConfigured`
 * é false), as chaves reais gravadas no Redis sob `CACHE_KEY_PREFIX`. Sem a limpeza do Redis, um
 * resultado cacheado por um teste "vazava" como cache hit indevido para o próximo teste que espera
 * exercitar um caminho sem cache (achado real: 2 testes de `hunter.service.test.ts` falhavam só no
 * gate de CI, nunca localmente, porque só lá `redisConfigured` é true) — best-effort (nunca lança:
 * uma falha ao limpar o Redis não deve derrubar o teste que está só tentando garantir isolamento).
 */
export async function resetProviderCacheForTests(): Promise<void> {
  memoryCache.clear();
  if (!redisConfigured) return;
  try {
    const keys = await cacheConnection.keys(`${CACHE_KEY_PREFIX}*`);
    if (keys.length > 0) await cacheConnection.del(...keys);
  } catch (error: any) {
    logger.warn(
      { err: error },
      'resetProviderCacheForTests: falha ao limpar o Redis — cache pode vazar entre testes',
    );
  }
}

export interface ProviderCacheOptions {
  /** TTL em segundos. Default: DEFAULT_PROVIDER_CACHE_TTL_SECONDS (via env quando não informado). */
  ttlSeconds?: number;
}

export async function getCachedProviderResult<T>(key: string): Promise<T | undefined> {
  if (redisConfigured) {
    try {
      const raw = await cacheConnection.get(key);
      if (raw == null) return undefined;
      return JSON.parse(raw) as T;
    } catch (error: any) {
      // Redis flakiness nunca deve derrubar a chamada real ao provider — trata como cache
      // miss (mesma postura de outros usos de cacheConnection neste repo).
      logger.warn(
        { err: error, key },
        'providerCache: falha ao ler do Redis — usando fallback em memória só para esta entrada',
      );
      return memoryCacheGet<T>(key, Date.now());
    }
  }
  return memoryCacheGet<T>(key, Date.now());
}

export async function setCachedProviderResult<T>(
  key: string,
  value: T,
  options: ProviderCacheOptions = {},
): Promise<void> {
  const ttlSeconds = clampTtlSeconds(options.ttlSeconds ?? getConfiguredTtlSeconds());
  if (redisConfigured) {
    try {
      await cacheConnection.set(key, JSON.stringify(value), 'EX', ttlSeconds);
      return;
    } catch (error: any) {
      logger.warn(
        { err: error, key },
        'providerCache: falha ao gravar no Redis — usando fallback em memória só para esta entrada',
      );
    }
  }
  memoryCacheSet(key, value, ttlSeconds * 1000, Date.now());
}

/**
 * Executa `fetcher` só quando não há resultado em cache válido para `key`; grava o resultado (a
 * menos que `shouldCache` devolva false — usado para não cachear respostas de erro/vazias, que
 * devem poder ser retentadas na próxima chamada) e devolve o valor (do cache ou recém-buscado).
 */
export async function withProviderCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: ProviderCacheOptions & { shouldCache?: (value: T) => boolean } = {},
): Promise<T> {
  const cached = await getCachedProviderResult<T>(key);
  if (cached !== undefined) return cached;

  const value = await fetcher();
  const shouldCache = options.shouldCache ?? (() => true);
  if (shouldCache(value)) {
    await setCachedProviderResult(key, value, options);
  }
  return value;
}
