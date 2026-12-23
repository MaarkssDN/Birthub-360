import { createHash } from 'node:crypto';
import { logger } from '../../lib/logger.js';
import { cacheConnection, redisConfigured } from '../../lib/queue/redis.js';
import {
  isAutomationRedisAuthError,
  retryAutomationRedisCleanup,
  scheduleDeferredAutomationRedisCleanup,
} from './automation-redis-retry.js';

/**
 * Dedupe de disparo de automação (Onda 7 — gap de idempotência).
 *
 * Problema real: o mesmo evento de gatilho pode chegar ao motor mais de uma vez — replay de evento,
 * corrida entre dois workers processando a mesma automação periódica quase ao mesmo tempo, ou um
 * `.catch` de disparo assíncrono (`fireAutomations` em `LeadController.ts`) sendo acionado por um
 * retry de camada mais alta. Sem proteção, a mesma ação de automação roda duas vezes para o mesmo
 * evento (segunda notificação, segunda atividade criada, segunda ligação de SDR de voz).
 *
 * Estratégia: `SET key value NX EX ttl` no Redis já usado por filas/cache (`cacheConnection` de
 * `src/lib/queue/redis.ts`) — mesmo primitivo de `distributedLock.ts`, mas semântica diferente:
 * em sucesso a marca sobrevive pela janela de TTL ("já processei este evento"); quando o
 * kill-switch barra antes da 1ª tentativa (sem efeito), `releaseAutomationTriggerClaim` faz
 * compare-and-delete atômico com token do reivindicante (com retry + cleanup diferido); em falha
 * final o motor chama `releaseAutomationTrigger` para um replay legítimo poder reprocessar, em vez
 * de o claim transformar uma falha transitória em perda silenciosa por 30 minutos.
 *
 * Chave: hash determinístico de `automationId + organizationId + entity + entityId + trigger +
 * event.data` (`buildTriggerIdempotencyKey`), não um timestamp truncado. Um bucket de tempo teria
 * bordas arbitrárias (dois disparos genuinamente distintos, um a cada lado do limite do bucket, não
 * seriam deduplicados; um replay genuíno bem no limite do bucket poderia escapar). Hashear o
 * conteúdo do evento resolve isso com precisão: dois disparos com o mesmo `data` são, por definição,
 * o mesmo evento de negócio (mesmo `status`/`owner`/etc. capturados no mesmo instante), e dois
 * disparos legítimos e distintos (ex.: lead mudou de status duas vezes em minutos) sempre carregam
 * `data` diferente (o novo `status`), então nunca colidem.
 *
 * Curto prazo de propósito (TTL, não coluna nova em `Automation`/`AuditLog`): cobre o caso real de
 * replay/corrida (segundos a poucos minutos) sem precisar de schema novo — ver handoff em
 * `.agents/handoffs/onda-40/07-para-01-idempotencia-automacao.md` para o caso em que uma trilha
 * permanente vier a ser necessária.
 *
 * Fail-open quando o Redis está indisponível ou não configurado: negar a execução de uma automação
 * legítima porque o Redis caiu é pior do que, raramente, deixá-la rodar duas vezes — que já era o
 * comportamento antes desta mudança. `distributedLock.ts` é fail-closed porque protege uma ação que
 * não pode rodar concorrentemente (ex.: scanner) contra corrupção; aqui o pior caso de uma falha de
 * dedupe é apenas voltar ao comportamento pré-existente.
 */

const KEY_PREFIX = 'automation:trigger:';

/** Janela de deduplicação: cobre replay/corrida real sem reter estado indefinidamente. */
export const TRIGGER_IDEMPOTENCY_TTL_SECONDS = 30 * 60;

export type TriggerClaimResult = 'claimed' | 'duplicate' | 'unavailable';

/**
 * Token do reivindicante derivado do correlationId da execução: um processo
 * novo, após restart, reconstrói o mesmo token a partir do descritor durável
 * de cleanup (correlationId + idempotencyKey) sem que nenhuma credencial
 * precise ser gravada no AuditLog. Só serve para o compare-and-delete deste
 * claim específico.
 */
export function buildAutomationClaimToken(correlationId: string, idempotencyKey: string): string {
  return createHash('sha256')
    .update(`automation-claim:${correlationId}:${idempotencyKey}`)
    .digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`)
    .join(',')}}`;
}

/**
 * Campos voláteis removidos da identidade antes do hash (achado A2): produtores enviam o
 * lead inteiro em `event.data`, incluindo `updatedAt`/`lastInteraction`/carimbos de sync —
 * um replay do mesmo evento de negócio com carimbo diverso gerava chave diferente e NÃO
 * deduplicava. Identidade é o fato de negócio (status/owner/etc.), não o relógio.
 */
const VOLATILE_IDENTITY_KEYS = new Set([
  'updatedAt',
  'lastInteraction',
  'bitrixSyncedAt',
  'syncedAt',
  'timestamp',
  'occurredAt',
  'eventAt',
]);

function stripVolatile(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (!VOLATILE_IDENTITY_KEYS.has(key)) out[key] = stripVolatile(v);
    }
    return out;
  }
  return value;
}

export interface TriggerIdentity {
  automationId: string;
  organizationId: string;
  entity: string;
  entityId: string;
  trigger: string;
  data: Record<string, unknown>;
}

/** Hash determinístico da identidade do disparo — ver justificativa acima. */
export function buildTriggerIdempotencyKey(identity: TriggerIdentity): string {
  return createHash('sha256')
    .update(stableStringify({ ...identity, data: stripVolatile(identity.data) }))
    .digest('hex');
}

/**
 * Reivindica o direito de executar este disparo uma única vez dentro da janela de TTL.
 * - `claimed`: primeira vez que este disparo é visto — pode executar a ação normalmente.
 * - `duplicate`: já reivindicado antes dentro da janela — pular a ação (evento repetido).
 * - `unavailable`: Redis indisponível/não configurado — segue executando (fail-open, ver acima).
 */
export async function claimAutomationTrigger(
  key: string,
  ttlSeconds: number = TRIGGER_IDEMPOTENCY_TTL_SECONDS,
  token: string = '1',
): Promise<TriggerClaimResult> {
  if (!redisConfigured) return 'unavailable';
  try {
    const result = await cacheConnection.set(`${KEY_PREFIX}${key}`, token, 'EX', ttlSeconds, 'NX');
    return result === 'OK' ? 'claimed' : 'duplicate';
  } catch (err: any) {
    logger.warn(
      { err, key },
      'Redis indisponível para dedupe de disparo de automação; executando sem proteção de idempotência.',
    );
    return 'unavailable';
  }
}

const RELEASE_CLAIM_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current == false then
  return -1
end
if current == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export type AutomationClaimReleaseResult = 'released' | 'deferred' | 'failed';

async function releaseClaimOnce(key: string, token: string): Promise<boolean> {
  const result = await cacheConnection.eval(RELEASE_CLAIM_SCRIPT, 1, `${KEY_PREFIX}${key}`, token);
  return Number(result) === 1 || Number(result) === -1;
}

/**
 * Libera um claim reivindicado com `token`, somente se a marca ainda for dele
 * (compare-and-delete atômico). Uso restrito a não-execução comprovada antes de
 * qualquer efeito (kill-switch na janela lote→1ª tentativa): o replay do mesmo
 * evento volta a poder executar. Claim de outro processo retorna `failed` sem
 * apagar nada. Claim já ausente retorna `released`: não há dedupe a liberar
 * (TTL expirado ou uma tentativa anterior apagou e a resposta se perdeu).
 * Erro transitório é retentado de forma limitada; outage além do retry curto
 * agenda cleanup diferido deduplicado neste processo (`deferred`) para liberar
 * quando o Redis voltar, em vez de dedupar replay até o TTL. Auth, teto de
 * pendências ou Redis não configurado retornam `failed` — dedupe segue valendo.
 */
export async function releaseAutomationTriggerClaim(
  key: string,
  token: string,
): Promise<AutomationClaimReleaseResult> {
  if (!redisConfigured) return 'failed';
  try {
    const released = await retryAutomationRedisCleanup(() => releaseClaimOnce(key, token));
    return released ? 'released' : 'failed';
  } catch (err: any) {
    const scheduled = isAutomationRedisAuthError(err)
      ? 'dropped'
      : scheduleDeferredAutomationRedisCleanup({
          id: `claim:${key}:${token}`,
          operation: () => releaseClaimOnce(key, token),
          onSuccess: () =>
            logger.info(
              { key },
              'Claim de automação sem efeito liberado pelo cleanup diferido após outage do Redis.',
            ),
          onExhausted: (deferredErr) =>
            logger.warn(
              { err: deferredErr, key },
              'Cleanup diferido esgotou as tentativas; claim de automação sem efeito segue dedupando até o TTL.',
            ),
        });
    logger.warn(
      { err, key, deferredCleanup: scheduled },
      scheduled === 'dropped'
        ? 'Redis indisponível para liberar claim de automação sem efeito; dedupe segue valendo na janela.'
        : 'Redis indisponível para liberar claim de automação sem efeito; cleanup diferido agendado neste processo.',
    );
    return scheduled === 'dropped' ? 'failed' : 'deferred';
  }
}

/**
 * Libera o claim após falha final da ação. Sem isto, o claim feito ANTES de executar
 * bloqueava qualquer replay do mesmo evento pelo TTL inteiro, mesmo quando nada foi
 * concluído — falha transitória virava perda. Nunca lança: se o Redis cair aqui, o
 * pior caso é voltar ao comportamento anterior (claim expira pelo TTL).
 */
export async function releaseAutomationTrigger(key: string): Promise<void> {
  if (!redisConfigured) return;
  try {
    await cacheConnection.del(`${KEY_PREFIX}${key}`);
  } catch (err: any) {
    logger.warn(
      { err, key },
      'Redis indisponível ao liberar claim de automação após falha; claim expira pelo TTL.',
    );
  }
}
