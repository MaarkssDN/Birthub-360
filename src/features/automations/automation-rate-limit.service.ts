import { logger } from '../../lib/logger.js';
import { cacheConnection, redisConfigured } from '../../lib/queue/redis.js';
import {
  isAutomationRedisAuthError,
  retryAutomationRedisCleanup,
  scheduleDeferredAutomationRedisCleanup,
} from './automation-redis-retry.js';

/**
 * Rate-limit de execução por tenant+regra (G4 — residual do motor de automações).
 *
 * Problema: circuit-breaker (falhas consecutivas) e teto de regras por evento já existiam,
 * mas nada limitava o VOLUME de execuções bem-sucedidas de uma mesma regra — um tenant com
 * evento em massa (importação, sync, loop de integração) disparava a mesma ação milhares de
 * vezes por minuto (notificação/e-mail/ligação/webhook), sem bound nenhum.
 *
 * Estratégia: janela DESLIZANTE exata (sliding log) por tenant+regra no Redis já usado por
 * filas/cache (`cacheConnection`, mesmo primitivo do dedupe em
 * `automation-idempotency.service.ts`). Sorted-set de timestamps das execuções PERMITIDAS,
 * poda+contagem+gravação num único script Lua: atômico entre instâncias, sem corrida
 * leitura→gravação. A janela fixa anterior permitia até 2× o limite na borda (burst no fim
 * de uma janela + burst no início da seguinte); aqui cada execução ocupa vaga por exatamente
 * `windowSeconds` e a vaga libera quando ela sai da janela. Tentativa NEGADA não é gravada:
 * rajada de negadas não empurra a liberação para além do contrato. Membros por chave são no
 * máximo o limite configurado (teto 10_000) e a chave expira com a janela.
 * A checagem roda ANTES do claim de idempotência e da ação: excesso pula sem executar e sem
 * consumir o claim — o mesmo evento pode executar quando uma vaga liberar.
 *
 * Fallback por instância: sem Redis configurado ou com Redis indisponível, um contador em
 * memória mantém o bound NESTA instância (limite efetivo = limite × nº de instâncias —
 * declarado, não é garantia distribuída). Diferente do dedupe (fail-open), aqui negar o
 * excesso é o comportamento seguro: a regra volta a executar na próxima janela.
 *
 * Config por env, lida a cada checagem (operador ajusta sem redeploy de código):
 * - `AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW` (default 60, teto 10_000)
 * - `AUTOMATION_RATE_LIMIT_WINDOW_SECONDS` (default 60, teto 3_600)
 * Valor inválido/zero/negativo cai no default; abusivo é limitado ao teto.
 */

const KEY_PREFIX = 'automation:ratelimit:';

export const DEFAULT_RATE_LIMIT_MAX_PER_WINDOW = 60;
export const MAX_RATE_LIMIT_MAX_PER_WINDOW = 10_000;
export const DEFAULT_RATE_LIMIT_WINDOW_SECONDS = 60;
export const MAX_RATE_LIMIT_WINDOW_SECONDS = 3_600;

export interface AutomationRateLimitConfig {
  maxPerWindow: number;
  windowSeconds: number;
}

function resolveBoundedInt(raw: string | undefined, fallback: number, ceiling: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(Math.floor(parsed), ceiling);
}

export function resolveAutomationRateLimitConfig(
  env: NodeJS.ProcessEnv = process.env,
): AutomationRateLimitConfig {
  return {
    maxPerWindow: resolveBoundedInt(
      env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW,
      DEFAULT_RATE_LIMIT_MAX_PER_WINDOW,
      MAX_RATE_LIMIT_MAX_PER_WINDOW,
    ),
    windowSeconds: resolveBoundedInt(
      env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS,
      DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
      MAX_RATE_LIMIT_WINDOW_SECONDS,
    ),
  };
}

export interface AutomationRateLimitResult {
  allowed: boolean;
  /**
   * Execuções permitidas dentro da janela deslizante incluindo esta tentativa
   * (negada conta como `limit + 1`, mas não é persistida).
   */
  count: number;
  limit: number;
  windowSeconds: number;
  /** `redis` = contador distribuído; `memory` = fallback por instância (limite × instâncias). */
  source: 'redis' | 'memory';
  /**
   * Identidade da vaga consumida (só quando `allowed`): permite estornar exatamente
   * esta vaga via `refundAutomationRateLimit` quando nenhum efeito acontece
   * (duplicado no claim, kill-switch na janela lote→1ª tentativa).
   */
  member?: string;
}

// Janela deslizante atômica: poda timestamps fora da janela, conta os restantes e só grava
// esta tentativa se houver vaga (negada não persiste, não trava a janela além do contrato).
// PEXPIRE renovado a cada checagem mantém a chave viva enquanto houver membro na janela,
// mesmo se o operador aumentar a janela via env no meio do caminho.
const SLIDING_WINDOW_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
redis.call('PEXPIRE', KEYS[1], window)
if count < limit then
  redis.call('ZADD', KEYS[1], now, ARGV[4])
  return {1, count + 1}
end
return {0, count + 1}
`;

// Membro único por tentativa permitida: mesmo ms em instâncias distintas não colide no ZADD.
let memberSequence = 0;
function nextMember(now: number): string {
  memberSequence = (memberSequence + 1) % Number.MAX_SAFE_INTEGER;
  return `${now}:${process.pid}:${memberSequence}:${Math.random().toString(36).slice(2)}`;
}

interface MemorySlot {
  ts: number;
  member: string;
}

const memoryState = new Map<string, MemorySlot[]>();

export function __resetAutomationRateLimitForTests(): void {
  memoryState.clear();
}

function checkInMemory(
  key: string,
  windowMs: number,
  limit: number,
  now: number,
  member: string,
): { allowed: boolean; count: number } {
  // Poda oportunista: sem isto o mapa cresceria com uma entrada por regra para sempre.
  if (memoryState.size > 10_000) {
    for (const [k, slots] of memoryState) {
      const kept = slots.filter((slot) => slot.ts > now - windowMs);
      if (kept.length === 0) memoryState.delete(k);
      else memoryState.set(k, kept);
    }
  }
  const kept = (memoryState.get(key) ?? []).filter((slot) => slot.ts > now - windowMs);
  if (kept.length < limit) {
    kept.push({ ts: now, member });
    memoryState.set(key, kept);
    return { allowed: true, count: kept.length };
  }
  memoryState.set(key, kept);
  return { allowed: false, count: kept.length + 1 };
}

/**
 * Conta uma tentativa de execução da regra na janela deslizante e diz se ela pode prosseguir.
 * Chave por tenant+regra (sem bucket: a janela desliza com `now`): regra de outro tenant
 * (ou outra regra do mesmo tenant) nunca consome a cota desta.
 */
export async function checkAutomationRateLimit(
  input: { organizationId: string; automationId: string; memberId?: string },
  now: number = Date.now(),
): Promise<AutomationRateLimitResult> {
  const { maxPerWindow, windowSeconds } = resolveAutomationRateLimitConfig();
  const windowMs = windowSeconds * 1000;
  const key = `${KEY_PREFIX}${input.organizationId}:${input.automationId}`;
  // memberId do chamador (correlationId da execução) torna a vaga
  // reconstruível após restart a partir do descritor durável de cleanup;
  // sem ele, membro aleatório único como antes.
  const member = input.memberId ?? nextMember(now);

  if (redisConfigured) {
    try {
      const reply = (await cacheConnection.eval(
        SLIDING_WINDOW_SCRIPT,
        1,
        key,
        String(now),
        String(windowMs),
        String(maxPerWindow),
        member,
      )) as [number, number] | null;
      const allowedFlag = Number(reply?.[0]);
      const count = Number(reply?.[1]);
      if ((allowedFlag === 0 || allowedFlag === 1) && Number.isFinite(count) && count >= 1) {
        return {
          allowed: allowedFlag === 1,
          count,
          limit: maxPerWindow,
          windowSeconds,
          source: 'redis',
          ...(allowedFlag === 1 ? { member } : {}),
        };
      }
      logger.warn(
        { organizationId: input.organizationId, automationId: input.automationId, reply },
        'Resposta inesperada do Redis no rate-limit de automação; usando fallback por instância.',
      );
    } catch (err: any) {
      logger.warn(
        { err, organizationId: input.organizationId, automationId: input.automationId },
        'Redis indisponível para rate-limit de automação; usando fallback por instância.',
      );
    }
  }

  const { allowed, count } = checkInMemory(key, windowMs, maxPerWindow, now, member);
  return {
    allowed,
    count,
    limit: maxPerWindow,
    windowSeconds,
    source: 'memory',
    ...(allowed ? { member } : {}),
  };
}

export type AutomationRateLimitRefundResult = 'refunded' | 'deferred' | 'failed';

/**
 * Estorna exatamente a vaga `member` consumida por uma checagem permitida, na
 * mesma fonte onde ela foi gravada. Uso restrito a não-execução comprovada
 * antes de qualquer efeito (duplicado no claim, kill-switch na janela
 * lote→1ª tentativa): sem estorno, replay barrado comia cota da janela e
 * podia empurrar evento legítimo seguinte para `skipped_rate_limited`.
 * Vaga já expirada/ausente na primeira tentativa retorna `failed` sem tocar
 * nas demais vagas. Erro transitório é retentado de forma limitada; se uma
 * tentativa posterior não encontra o membro, a vaga já não consome cota
 * (estorno anterior com resposta perdida ou expiração) e o resultado é
 * `refunded`. Outage além do retry curto agenda cleanup diferido deduplicado
 * neste processo (`deferred`) para estornar quando o Redis voltar. Auth, teto
 * de pendências ou Redis não configurado retornam `failed` — a cota segue
 * consumida até sair da janela.
 */
export async function refundAutomationRateLimit(
  input: { organizationId: string; automationId: string },
  member: string | undefined,
  source: 'redis' | 'memory',
): Promise<AutomationRateLimitRefundResult> {
  if (!member) return 'failed';
  const key = `${KEY_PREFIX}${input.organizationId}:${input.automationId}`;
  if (source === 'memory') {
    const slots = memoryState.get(key);
    if (!slots) return 'failed';
    const kept = slots.filter((slot) => slot.member !== member);
    if (kept.length === slots.length) return 'failed';
    if (kept.length === 0) memoryState.delete(key);
    else memoryState.set(key, kept);
    return 'refunded';
  }
  if (!redisConfigured) return 'failed';
  const refundOnce = async (absentCountsAsRefunded: boolean): Promise<boolean> => {
    const removed = await cacheConnection.zrem(key, member);
    return Number(removed) === 1 || (absentCountsAsRefunded && Number(removed) === 0);
  };
  try {
    const refunded = await retryAutomationRedisCleanup((attempt) => refundOnce(attempt > 0));
    return refunded ? 'refunded' : 'failed';
  } catch (err: any) {
    const scheduled = isAutomationRedisAuthError(err)
      ? 'dropped'
      : scheduleDeferredAutomationRedisCleanup({
          id: `quota:${key}:${member}`,
          operation: () => refundOnce(true),
          onSuccess: () =>
            logger.info(
              { organizationId: input.organizationId, automationId: input.automationId },
              'Cota de automação sem efeito estornada pelo cleanup diferido após outage do Redis.',
            ),
          onExhausted: (deferredErr) =>
            logger.warn(
              {
                err: deferredErr,
                organizationId: input.organizationId,
                automationId: input.automationId,
              },
              'Cleanup diferido esgotou as tentativas; cota de automação sem efeito segue consumida até sair da janela.',
            ),
        });
    logger.warn(
      {
        err,
        organizationId: input.organizationId,
        automationId: input.automationId,
        deferredCleanup: scheduled,
      },
      scheduled === 'dropped'
        ? 'Redis indisponível para estornar cota de automação sem efeito; vaga segue consumida na janela.'
        : 'Redis indisponível para estornar cota de automação sem efeito; cleanup diferido agendado neste processo.',
    );
    return scheduled === 'dropped' ? 'failed' : 'deferred';
  }
}
