/**
 * Intent durável de compensação pós-geração (H70).
 *
 * A compensação tardia anterior era só uma promise local: se o processo
 * morresse entre a escrita tardia (pós-abort/deadline) e o delete
 * compensatório, o registro órfão ficava para sempre. Sem schema novo, o
 * intent é gravado ANTES da escrita na tabela existente `AuditLog`
 * (entity/action próprios, tenantId = organização, details só com
 * kind + ids pré-gerados — sem conteúdo/PII):
 *
 * - escrita confirmada dentro do orçamento → intent é removido na hora
 *   (marcador CONFIRMED legado de versões anteriores é limpo na varredura;
 *   sem isso cada escrita feliz acumulava uma linha até a org ler de novo);
 * - escrita tardia compensada no processo → alvo deletado e intent removido;
 * - processo morto / delete falho → intent PENDING sobrevive e a
 *   recuperação (oportunística antes das leituras que exporiam o órfão
 *   e periódica pelo worker de drenagem, p/ org sem tráfego) deleta o
 *   alvo tenant/usuário-scoped e remove o intent;
 * - intent ilegível/sem escopo seguro → QUARANTINED (sai da fila para não
 *   bloquear a cabeça da varredura, details preservados p/ inspeção) e é
 *   expurgado após a retenção de quarentena.
 *
 * A graça antes de recuperar precisa exceder a escrita legítima mais lenta
 * (deadline da rota ≤300s + statement timeout): recuperar cedo demais
 * deletaria o intent de uma escrita ainda em voo noutra instância e o
 * registro nasceria órfão sem marcador. Deletes são idempotentes, então
 * recuperações concorrentes são inofensivas (sem claim).
 */
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import {
  acquireDistributedLock,
  type DistributedLock,
} from '../../../lib/queue/distributedLock.js';
import { cacheConnection, redisConfigured } from '../../../lib/queue/redis.js';

export const COMPENSATION_INTENT_ENTITY = 'AiCompensationIntent';
const ACTION_PENDING = 'PENDING';
const ACTION_CONFIRMED = 'CONFIRMED';
const ACTION_QUARANTINED = 'QUARANTINED';
export const COMPENSATION_GRACE_MS = 10 * 60_000;
/** Retenção do marcador em quarentena (ilegível) antes do expurgo. */
export const COMPENSATION_QUARANTINE_RETENTION_MS = 30 * 24 * 60 * 60_000;
const RECOVERY_THROTTLE_MS = 60_000;
/**
 * Heartbeat da reserva: renova a janela enquanto a varredura está em voo,
 * mesmo sem progresso (query única travada). Sem ele, a reserva vencia
 * aos 60s e cada leitura seguinte empilhava outra varredura/query
 * condenada no banco degradado. O timer morre com o processo — processo
 * morto segue expirando a reserva normalmente.
 */
const RECOVERY_RESERVATION_HEARTBEAT_MS = 20_000;
/**
 * Trava distribuída (Redis) da varredura por org: a reserva/throttle
 * locais são por instância — sem ela, cada réplica varria a mesma org
 * na mesma janela e o backoff não somava (DB degradado martelado por
 * N instâncias). TTL inicial cobre a varredura (heartbeat renova); no
 * desfecho a trava NÃO é liberada: o TTL vira a janela de
 * throttle/backoff compartilhada. Sem Redis configurado a trava é
 * assumida (instância única, política do distributedLock); Redis
 * indisponível é fail-open aqui — deletes são idempotentes e expor
 * órfão por falta de trava é pior que duplicada rara no outage.
 */
const RECOVERY_LOCK_TTL_SECONDS = 60;
/**
 * Sequência de falhas sem progresso compartilhada no Redis: a janela já
 * era compartilhada pelo TTL da trava, mas a contagem era só local —
 * outra instância (ou restart) voltava ao retry rápido de 5s e o
 * backoff não somava. Valor `contagem:expiraEmMs`; expira espera+60s
 * após o desfecho (org ociosa esquece, como na poda local) e a
 * aquisição da trava estende a validade p/ varredura longa não perder
 * a sequência no meio. Sem Redis/indisponível vale a sequência local.
 */
const RECOVERY_SHARED_FAILURES_TOUCH_MS = 180_000;
const RECOVERY_SHARED_FAILURES_MAX = 10;
/**
 * Throttle quando a varredura anterior bateu no teto (backlog restante):
 * a próxima leitura continua drenando em segundos, sem aumentar a
 * latência de cada leitura. Sem backlog, vale o throttle cheio.
 * Falha com restante conhecido também começa aqui (transitório pode
 * resolver), mas repeti-la sem progresso dobra a espera até o throttle
 * cheio — DB degradado/intent venenoso não é martelado a cada 5s/org.
 */
const RECOVERY_BACKLOG_THROTTLE_MS = 5_000;
const RECOVERY_LIMIT = 20;
/** Teto de linhas examinadas por varredura (além das recuperadas). */
const RECOVERY_SCAN_LIMIT = 200;
/**
 * Orçamento separado p/ marcadores CONFIRMED legados: são só linhas de
 * marcador (alvo já confirmado, nada a compensar), então saem em bulk
 * numa query só — sem consumir o orçamento de recuperação de órfãos
 * PENDING nem ficar na frente deles na fila (timestamp asc).
 */
const CONFIRMED_CLEANUP_LIMIT = 500;

export type CompensationKind = 'report' | 'assistant-turn';

/**
 * Resultado da varredura, por categoria. Antes era um número só somando
 * órfãos recuperados + marcadores CONFIRMED limpos: quem lesse o retorno
 * não distinguia compensação real de limpeza legada, quarentena/expurgo
 * ficavam invisíveis, contava tentados (não o count real do delete — em
 * concorrência outra instância pode ter removido) e 0 era ambíguo entre
 * throttled, falha e nada a fazer.
 */
export interface CompensationRecoveryResult {
  /** Órfãos PENDING compensados (alvo deletado + marcador removido). */
  recoveredOrphans: number;
  /** Marcadores CONFIRMED legados limpos em bulk (alvo jamais tocado). */
  confirmedCleaned: number;
  /** Ilegíveis/sem escopo movidos para QUARANTINED nesta varredura. */
  quarantined: number;
  /** Marcadores QUARANTINED expurgados pela retenção. */
  quarantinePurged: number;
  /**
   * Linhas PENDING efetivamente examinadas (inclui falhas/quarentena;
   * linha só buscada na página além do `limit` não conta — não foi
   * examinada). Antes era um `scanned` genérico só de PENDING: a
   * limpeza CONFIRMED (até 500 linhas) ficava invisível e quem lia o
   * retorno subestimava o trabalho da varredura.
   */
  pendingScanned: number;
  /** Linhas CONFIRMED legadas examinadas p/ limpeza bulk. */
  confirmedScanned: number;
  /**
   * Resta trabalho conhecido p/ próxima varredura: teto atingido ou
   * falha com item restante conhecido (alvo/quarentena/marcador/bulk
   * que não saiu). Quem drena pelo retorno continua; o throttle
   * interno encurta p/ 5s — mas falha repetida sem progresso faz
   * backoff exponencial por org (5s→10s→20s→40s→60s), então quem
   * drenar deve respeitar `throttled` em vez de presumir 5s sempre.
   * Falha sem restante conhecido (findMany/expurgo, ex. DB
   * indisponível) NÃO marca backlog — é só `failed`, com throttle
   * cheio de backoff p/ não martelar o banco.
   */
  backlogRemaining: boolean;
  /** Varredura nem rodou (throttle por org); contadores zerados. */
  throttled: boolean;
  /**
   * Alguma etapa falhou (contadores parciais): distingue varredura
   * vazia de falha com scanned zerado. `failed` sozinho não implica
   * backlog (ver acima): drenar/retry rápido é `backlogRemaining`.
   * Expurgo da quarentena é deleteMany por predicado de retenção,
   * sem materializar linhas — não entra em nenhum *Scanned, só em
   * `quarantinePurged`.
   */
  failed: boolean;
}

const EMPTY_RECOVERY: CompensationRecoveryResult = {
  recoveredOrphans: 0,
  confirmedCleaned: 0,
  quarantined: 0,
  quarantinePurged: 0,
  pendingScanned: 0,
  confirmedScanned: 0,
  backlogRemaining: false,
  throttled: false,
  failed: false,
};

export interface CompensationIntent {
  id: string;
  organizationId: string;
  actorId?: string;
  kind: CompensationKind;
  targetIds: string[];
}

interface IntentDetails {
  v: 1;
  kind: CompensationKind;
  targetIds: string[];
}

interface RecoveryThrottleState {
  /** Antes disso a próxima varredura da org é throttled. */
  nextAllowedAt: number;
  /** Varreduras seguidas com falha e sem progresso (backoff). */
  consecutiveFailures: number;
  /**
   * Dono da janela reservada. A reserva renova a cada página/fase que a
   * varredura completa (progresso prova vida) e por heartbeat enquanto
   * ela está em voo (query única travada não ganha duplicada empilhando
   * query condenada): varredura longa ativa não ganha duplicada na mesma
   * org só porque passou de 60s. Query travada para sempre segura a
   * janela da org enquanto o processo viver — statement timeout do
   * banco ou restart libera. Reserva em voo não expira pelo relógio
   * (só o desfecho limpa o dono): event loop bloqueado atrasa o
   * heartbeat, mas não libera duplicada ao destravar. Se o estado for
   * substituído, o desfecho antigo não sobrescreve o da nova.
   * Estado local é em memória por instância, mas janela e sequência
   * de falhas são compartilhadas via Redis por org: contended = outra
   * instância varrendo/janela dela vigente; TTL do desfecho =
   * throttle/backoff p/ todas e a contagem compartilhada faz o
   * backoff somar entre instâncias/restart. Sem Redis (ou Redis
   * indisponível, fail-open) volta a ser só local.
   */
  reservationId?: number;
}

const recoveryThrottleByOrg = new Map<string, RecoveryThrottleState>();
let recoveryReservationSeq = 0;

/** Só para testes: limpa o throttle de recuperação entre casos. */
export function __resetCompensationRecoveryThrottleForTests(): void {
  recoveryThrottleByOrg.clear();
}

function sharedFailuresKey(organizationId: string): string {
  return `compensation-intent-recovery-failures:${organizationId}`;
}

/**
 * Registro de organizações com intent p/ a varredura periódica em escala:
 * sem ele o tick de 60s listava TODAS as organizações e varria cada uma
 * (~3 queries + trava Redis por org, mesmo vazia) — com N grande a
 * varredura passava do tick e a fila acumulava. Sorted set score=vencimento
 * (criação+graça); `LT` mantém o vencimento mais cedo. É só índice de
 * descoberta: a verdade segue no AuditLog, então registro perdido (Redis
 * fora na criação, processo morto antes do zadd) é coberto pela varredura
 * completa horária de fallback, e registro a mais só custa uma varredura
 * vazia que se remove. Sem schema novo (índice/tabela própria = Pina/DB).
 */
const RECOVERY_ORGS_KEY = 'compensation-intent-recovery-orgs';
/**
 * Lease do claim de organizações vencidas: listar sem reivindicar fazia
 * réplicas selecionarem o mesmo lote e as orgs sujas mais antigas
 * famintarem as demais além do teto do lote. O claim avança o score
 * p/ o fim do lease atomicamente; limpa sai pelo score do lease, suja
 * volta vencida em `now` (atrás das ainda não reivindicadas) e crash
 * após o claim só atrasa até o lease vencer. Intent novo durante a
 * varredura regrava vencimento menor via LT e não é apagado.
 */
export const COMPENSATION_DUE_CLAIM_LEASE_MS = 5 * 60_000;
const RECOVERY_FULL_SWEEP_KEY = 'compensation-intent-recovery-full-sweep';
export const COMPENSATION_FULL_SWEEP_INTERVAL_MS = 60 * 60_000;

export interface DueCompensationIntentOrganization {
  organizationId: string;
  dueAt: number;
}

/** Best-effort, nunca lança: falhar aqui não pode derrubar a escrita. */
export async function registerCompensationIntentOrganization(
  organizationId: string,
  dueAt: number,
): Promise<void> {
  if (!redisConfigured) return;
  try {
    await cacheConnection.zadd(RECOVERY_ORGS_KEY, 'LT', dueAt, organizationId);
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Falha ao registrar organização p/ varredura de intents; fallback completo cobre',
    );
  }
}

/**
 * Reivindica organizações vencidas em lote limitado (claim atômico no
 * sorted set: seleciona vencidas e avança o score p/ o lease na mesma
 * operação). `dueAt` devolvido é o score do lease observado p/ o
 * forget condicional. `null` = registro indisponível (sem Redis/erro):
 * chamador cai p/ varredura completa — correção acima de custo, nunca
 * org esquecida por falha do índice.
 */
export async function claimDueCompensationIntentOrganizations(
  now: number,
  limit: number,
): Promise<DueCompensationIntentOrganization[] | null> {
  if (!redisConfigured) return null;
  try {
    const leaseUntil = now + COMPENSATION_DUE_CLAIM_LEASE_MS;
    const flat = (await cacheConnection.eval(
      `local due = redis.call('zrangebyscore', KEYS[1], '-inf', ARGV[2], 'WITHSCORES', 'LIMIT', 0, ARGV[3])
       local claimed = {}
       for i = 1, #due, 2 do
         redis.call('zadd', KEYS[1], ARGV[4], due[i])
         claimed[#claimed + 1] = due[i]
         claimed[#claimed + 1] = ARGV[4]
       end
       return claimed`,
      1,
      RECOVERY_ORGS_KEY,
      'claim',
      now,
      limit,
      leaseUntil,
    )) as string[];
    const due: DueCompensationIntentOrganization[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const dueAt = Number(flat[i + 1]);
      if (flat[i] && Number.isFinite(dueAt)) due.push({ organizationId: flat[i], dueAt });
    }
    return due;
  } catch (err) {
    logger.warn(
      { err },
      'Falha ao reivindicar organizações vencidas de intents; varredura completa',
    );
    return null;
  }
}

/**
 * Remove do registro só se o score observado na listagem não mudou:
 * intent novo durante a varredura regrava o vencimento e não pode ser
 * apagado pela limpeza da rodada anterior.
 */
export async function forgetCompensationIntentOrganization(
  organizationId: string,
  observedDueAt: number,
): Promise<void> {
  if (!redisConfigured) return;
  try {
    await cacheConnection.eval(
      `local score = redis.call('zscore', KEYS[1], ARGV[3])
       if score and tonumber(score) == tonumber(ARGV[2]) then
         return redis.call('zrem', KEYS[1], ARGV[3])
       end
       return 0`,
      1,
      RECOVERY_ORGS_KEY,
      'forget',
      observedDueAt,
      organizationId,
    );
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Falha ao remover organização do registro de intents; próxima varredura vazia remove',
    );
  }
}

/**
 * Gate compartilhado da varredura completa de fallback (horária): só a
 * réplica que reivindica varre todas; as demais só as vencidas do
 * registro. Sem Redis devolve true (comportamento histórico; o worker
 * BullMQ já exige Redis p/ tickar). Erro também devolve true.
 */
export async function claimCompensationIntentFullSweep(now: number): Promise<boolean> {
  if (!redisConfigured) return true;
  try {
    const claimed = await cacheConnection.set(
      RECOVERY_FULL_SWEEP_KEY,
      String(now),
      'PX',
      COMPENSATION_FULL_SWEEP_INTERVAL_MS,
      'NX',
    );
    return claimed === 'OK';
  } catch (err) {
    logger.warn({ err }, 'Falha no gate da varredura completa de intents; varrendo completa');
    return true;
  }
}

/**
 * Incremento atômico da sequência compartilhada (Lua): piso é a
 * sequência local+1 — se o Redis caiu num desfecho anterior, a
 * contagem local não regride quando ele volta. Devolve null sem
 * Redis ou em erro (chamador usa o piso local; nunca lança na leitura
 * que disparou a varredura).
 */
async function incrementSharedRecoveryFailures(
  organizationId: string,
  floor: number,
  finishedAt: number,
  backlogRemaining: boolean,
): Promise<number | null> {
  if (!redisConfigured) return null;
  try {
    const result = await cacheConnection.eval(
      `local raw = redis.call('get', KEYS[1])
       local count = 0
       local expires = 0
       if raw then
         local c, e = string.match(raw, '^(%d+):(%d+)$')
         if c then count = tonumber(c) expires = tonumber(e) end
       end
       local now = tonumber(ARGV[3])
       if expires <= now then count = 0 end
       local nxt = math.max(count + 1, tonumber(ARGV[2]))
       if nxt > ${RECOVERY_SHARED_FAILURES_MAX} then nxt = ${RECOVERY_SHARED_FAILURES_MAX} end
       local wait = 60000
       if ARGV[4] == '1' then wait = math.min(60000, 5000 * (2 ^ (nxt - 1))) end
       local ttl = wait + 60000
       redis.call('set', KEYS[1], nxt .. ':' .. (now + ttl), 'PX', ttl)
       return nxt`,
      1,
      sharedFailuresKey(organizationId),
      'increment',
      floor,
      finishedAt,
      backlogRemaining ? '1' : '0',
    );
    const parsed = Number(result);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Falha ao gravar sequência compartilhada de backoff de intents; usando sequência local',
    );
    return null;
  }
}

/** Progresso/sucesso zera a sequência compartilhada (best-effort). */
async function resetSharedRecoveryFailures(organizationId: string): Promise<void> {
  if (!redisConfigured) return;
  try {
    await cacheConnection.del(sharedFailuresKey(organizationId));
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Falha ao limpar sequência compartilhada de backoff de intents; expira pelo TTL',
    );
  }
}

/**
 * Aquisição da trava estende a validade da sequência vigente: sem
 * isso, varredura longa (além de espera+60s) perderia a contagem no
 * meio e a falha seguinte de outra instância recomeçaria do retry
 * rápido. Não cria nem ressuscita sequência expirada.
 */
async function touchSharedRecoveryFailures(organizationId: string, now: number): Promise<void> {
  if (!redisConfigured) return;
  try {
    await cacheConnection.eval(
      `local raw = redis.call('get', KEYS[1])
       if not raw then return 0 end
       local c, e = string.match(raw, '^(%d+):(%d+)$')
       if not c then return 0 end
       local count = tonumber(c)
       local expires = tonumber(e)
       local now = tonumber(ARGV[2])
       if count <= 0 or expires <= now then return 0 end
       expires = math.max(expires, now + tonumber(ARGV[3]))
       redis.call('set', KEYS[1], count .. ':' .. expires, 'PX', expires - now)
       return count`,
      1,
      sharedFailuresKey(organizationId),
      'touch',
      now,
      RECOVERY_SHARED_FAILURES_TOUCH_MS,
    );
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Falha ao estender sequência compartilhada de backoff de intents',
    );
  }
}

function parseDetails(details: string | null): IntentDetails | null {
  if (!details) return null;
  try {
    const parsed = JSON.parse(details) as Partial<IntentDetails>;
    if (parsed.v !== 1) return null;
    if (parsed.kind !== 'report' && parsed.kind !== 'assistant-turn') return null;
    if (!Array.isArray(parsed.targetIds) || parsed.targetIds.length === 0) return null;
    if (!parsed.targetIds.every((id) => typeof id === 'string' && id.length > 0)) return null;
    return { v: 1, kind: parsed.kind, targetIds: parsed.targetIds };
  } catch {
    return null;
  }
}

/**
 * Grava o intent ANTES da escrita (ids do alvo pré-gerados por quem chama).
 * Fail-closed: sem intent durável não há escrita — é ele que garante a
 * compensação se o processo morrer no meio.
 */
export async function createCompensationIntent(input: {
  organizationId: string;
  actorId?: string;
  kind: CompensationKind;
  targetIds: string[];
}): Promise<CompensationIntent> {
  const details: IntentDetails = { v: 1, kind: input.kind, targetIds: input.targetIds };
  const row = await prisma.auditLog.create({
    data: {
      action: ACTION_PENDING,
      entity: COMPENSATION_INTENT_ENTITY,
      entityId: input.targetIds[0],
      actorId: input.actorId,
      tenantId: input.organizationId,
      details: JSON.stringify(details),
    },
    select: { id: true },
  });
  // Índice de descoberta da varredura periódica (vencimento = fim da
  // graça). Sem await: Redis lento não atrasa a escrita; perda é coberta
  // pela varredura completa horária.
  void registerCompensationIntentOrganization(
    input.organizationId,
    Date.now() + COMPENSATION_GRACE_MS,
  );
  return { id: row.id, ...input };
}

/**
 * Escrita confirmada dentro do orçamento: o intent é removido na hora —
 * marcador CONFIRMED retido só acumulava uma linha por escrita feliz até a
 * próxima leitura da org (org sem leitura acumulava para sempre; AuditLog
 * não tem TTL). Retries curtos; falha definitiva lança (a rota falha em
 * vez de declarar sucesso com marcador pendente que a recuperação apagaria).
 */
export async function confirmCompensationIntent(intent: CompensationIntent): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { count } = await prisma.auditLog.deleteMany({
        where: {
          id: intent.id,
          tenantId: intent.organizationId,
          entity: COMPENSATION_INTENT_ENTITY,
          action: ACTION_PENDING,
        },
      });
      if (count === 1) return;
      throw new Error('Intent de compensação não estava pendente ao confirmar.');
    } catch (err) {
      lastError = err;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function deleteTargets(intent: CompensationIntent): Promise<void> {
  if (intent.kind === 'report') {
    await prisma.report.deleteMany({
      where: { id: { in: intent.targetIds }, organizationId: intent.organizationId },
    });
    return;
  }
  // assistant-turn é pessoal: sem actorId não há escopo seguro para deletar.
  if (!intent.actorId) throw new Error('Intent assistant-turn sem actorId; não compensar.');
  await prisma.assistantMessage.deleteMany({
    where: {
      id: { in: intent.targetIds },
      organizationId: intent.organizationId,
      userId: intent.actorId,
    },
  });
}

/**
 * Compensa agora (escrita tardia no mesmo processo): deleta o alvo e só
 * então remove o intent. Se o delete falhar, o intent segue PENDING para a
 * recuperação — nunca o contrário.
 */
export async function compensateIntentNow(intent: CompensationIntent): Promise<void> {
  await deleteTargets(intent);
  await prisma.auditLog.deleteMany({
    where: {
      id: intent.id,
      tenantId: intent.organizationId,
      entity: COMPENSATION_INTENT_ENTITY,
      action: ACTION_PENDING,
    },
  });
}

/**
 * Recuperação oportunística tenant-scoped: intents PENDING mais velhos que
 * a graça têm o alvo deletado e o marcador removido. A varredura pagina
 * além de intents ilegíveis/falhos (antes os 20 mais antigos bloqueavam a
 * cabeça da fila para sempre) e move ilegível/sem-escopo-seguro para
 * QUARANTINED, expurgado após a retenção de quarentena. Marcadores
 * CONFIRMED legados têm orçamento próprio em bulk (não consomem o teto de
 * órfãos nem bloqueiam a cabeça). Limitada e throttled por organização —
 * com backlog restante o throttle encurta p/ a próxima leitura seguir
 * drenando; falha de um intent não trava os demais nem a leitura.
 */
export async function recoverExpiredCompensationIntents(
  organizationId: string,
  options?: {
    now?: number;
    graceMs?: number;
    limit?: number;
    quarantineRetentionMs?: number;
    force?: boolean;
  },
): Promise<CompensationRecoveryResult> {
  const realStartedAt = Date.now();
  const now = options?.now ?? realStartedAt;
  let reservationId: number | undefined;
  if (!options?.force) {
    // Poda do throttle: sem isso o mapa retém uma entrada por org já
    // vista. Só poda quem já podia varrer há um throttle cheio (org
    // ociosa esquece o backoff); quem está em backoff fica. Reserva em
    // voo nunca é podada: apagar o dono/sequência no meio da varredura
    // fazia o desfecho recriar a janela com sequência zerada. Varredura
    // travada para sempre retém 1 entrada/org até o desfecho/restart.
    for (const [org, state] of recoveryThrottleByOrg) {
      if (state.reservationId === undefined && now >= state.nextAllowedAt + RECOVERY_THROTTLE_MS) {
        recoveryThrottleByOrg.delete(org);
      }
    }
    const state = recoveryThrottleByOrg.get(organizationId);
    // Reserva em voo neste processo não vence pelo relógio: ela só existe
    // enquanto a varredura dona não terminou (o desfecho limpa o dono;
    // processo morto perde o mapa inteiro). Expirar por nextAllowedAt
    // dependia do heartbeat disparar — event loop bloqueado (CPU) atrasa
    // o timer além dos 60s e, ao destravar, a leitura concorrente
    // assumia a janela duplicando a varredura ainda em voo.
    if (state && (state.reservationId !== undefined || now < state.nextAllowedAt)) {
      return { ...EMPTY_RECOVERY, throttled: true };
    }
    // Reserva a janela antes de varrer (concorrência da mesma org não
    // duplica a varredura); o fim ajusta nextAllowedAt pelo desfecho.
    // A reserva local é síncrona ANTES do await da trava distribuída:
    // duas chamadas concorrentes neste processo não passam as duas.
    reservationId = ++recoveryReservationSeq;
    recoveryThrottleByOrg.set(organizationId, {
      nextAllowedAt: now + RECOVERY_THROTTLE_MS,
      consecutiveFailures: state?.consecutiveFailures ?? 0,
      reservationId,
    });
  }
  let recoveryLock: DistributedLock | undefined;
  if (!options?.force) {
    const lock = await acquireDistributedLock(
      `compensation-intent-recovery:${organizationId}`,
      RECOVERY_LOCK_TTL_SECONDS,
    );
    if (!lock.acquired && lock.reason === 'contended') {
      // Outra instância varrendo (ou na janela de throttle/backoff
      // dela): throttled sem varrer. Janela local curta (5s) p/ tentar
      // de novo quando ela acabar — 60s locais cegariam esta instância
      // além da janela compartilhada.
      const current = recoveryThrottleByOrg.get(organizationId);
      if (current?.reservationId === reservationId) {
        recoveryThrottleByOrg.set(organizationId, {
          nextAllowedAt: now + RECOVERY_BACKLOG_THROTTLE_MS,
          consecutiveFailures: current.consecutiveFailures,
        });
      }
      return { ...EMPTY_RECOVERY, throttled: true };
    }
    // redis-unavailable: fail-open declarado (ver RECOVERY_LOCK_TTL).
    if (lock.acquired) {
      recoveryLock = lock;
      await touchSharedRecoveryFailures(organizationId, now);
    }
  }
  let recoveryLockLost = false;
  // Renovação da reserva por progresso: chamada no topo de cada página e
  // antes das fases seguintes. Só o dono renova (se outra assumiu a
  // janela, não toca); relógio é o injetado + duração real decorrida,
  // como no cálculo do fim.
  const renewReservation = (): void => {
    if (reservationId === undefined) return;
    const current = recoveryThrottleByOrg.get(organizationId);
    if (!current || current.reservationId !== reservationId) return;
    const currentAt = now + Math.max(0, Date.now() - realStartedAt);
    recoveryThrottleByOrg.set(organizationId, {
      ...current,
      nextAllowedAt: Math.max(current.nextAllowedAt, currentAt + RECOVERY_THROTTLE_MS),
    });
    // Heartbeat/progresso também renova a trava compartilhada; perder
    // a posse (TTL venceu com event loop bloqueado e outra assumiu)
    // não aborta: deletes idempotentes, só registra.
    if (recoveryLock) {
      void recoveryLock.renew(RECOVERY_LOCK_TTL_SECONDS).then((stillOurs) => {
        if (!stillOurs) {
          recoveryLockLost = true;
          logger.warn(
            { organizationId },
            'Trava distribuída da varredura de intents perdida no meio; seguindo (idempotente)',
          );
        }
      });
    }
  };
  // Heartbeat: sem progresso também renova (query travada). `unref` p/
  // nunca segurar o processo vivo; limpo antes do desfecho gravar a
  // próxima janela, senão renovaria o throttle já encerrado.
  const heartbeat =
    reservationId === undefined
      ? undefined
      : setInterval(renewReservation, RECOVERY_RESERVATION_HEARTBEAT_MS);
  heartbeat?.unref?.();
  const cutoff = new Date(now - (options?.graceMs ?? COMPENSATION_GRACE_MS));
  const limit = options?.limit ?? RECOVERY_LIMIT;
  let recovered = 0;
  let confirmedCleaned = 0;
  let quarantined = 0;
  let quarantinePurged = 0;
  let pendingScanned = 0;
  let confirmedScanned = 0;
  let backlogRemaining = false;
  let failed = false;
  const seenIds: string[] = [];
  try {
    while (recovered < limit && pendingScanned < RECOVERY_SCAN_LIMIT) {
      renewReservation();
      const rows = await prisma.auditLog.findMany({
        where: {
          tenantId: organizationId,
          entity: COMPENSATION_INTENT_ENTITY,
          action: ACTION_PENDING,
          timestamp: { lt: cutoff },
          // Sem cursor: linhas processadas somem/mudam de action no meio
          // da varredura; excluir os ids já vistos pagina sem pular ninguém.
          ...(seenIds.length > 0 ? { id: { notIn: [...seenIds] } } : {}),
        },
        orderBy: [{ timestamp: 'asc' }, { id: 'asc' }],
        take: Math.min(RECOVERY_LIMIT, RECOVERY_SCAN_LIMIT - pendingScanned),
        select: { id: true, actorId: true, details: true },
      });
      if (rows.length === 0) break;
      const markerIds: string[] = [];
      const quarantineIds: string[] = [];
      for (const row of rows) {
        // Teto de recuperação já atingido na página: as linhas
        // restantes foram só buscadas, não examinadas — não contam
        // em pendingScanned nem entram nos vistos.
        if (recovered + markerIds.length >= limit) break;
        pendingScanned++;
        seenIds.push(row.id);
        try {
          const details = parseDetails(row.details);
          const semEscopo = details?.kind === 'assistant-turn' && !row.actorId;
          if (!details || semEscopo) {
            // Permanente: nunca será compensável. Quarentena preserva
            // details p/ inspeção sem bloquear os demais nem deletar
            // alvo às cegas; expurgo pela retenção abaixo.
            quarantineIds.push(row.id);
            continue;
          }
          await deleteTargets({
            id: row.id,
            organizationId,
            actorId: row.actorId ?? undefined,
            kind: details.kind,
            targetIds: details.targetIds,
          });
          markerIds.push(row.id);
        } catch (err) {
          // Alvo não deletado: intent segue PENDING conhecido.
          failed = true;
          backlogRemaining = true;
          logger.warn(
            { err, organizationId, intentId: row.id },
            'Falha ao recuperar intent de compensação; segue pendente para a próxima varredura',
          );
        }
      }
      // Marcadores e quarentena da página em uma query cada: alvo já
      // deletado é idempotente, então falha aqui só reprocessa na
      // próxima varredura — nunca expõe órfão novo.
      if (quarantineIds.length > 0) {
        try {
          const { count } = await prisma.auditLog.updateMany({
            where: {
              id: { in: quarantineIds },
              tenantId: organizationId,
              entity: COMPENSATION_INTENT_ENTITY,
              action: ACTION_PENDING,
            },
            data: { action: ACTION_QUARANTINED },
          });
          quarantined += count;
          logger.warn(
            { organizationId, intentIds: quarantineIds },
            'Intents de compensação ilegíveis/sem escopo; movidos para quarentena (não deletar alvo às cegas)',
          );
        } catch (err) {
          // Ilegível segue PENDING conhecido.
          failed = true;
          backlogRemaining = true;
          logger.warn(
            { err, organizationId, intentIds: quarantineIds },
            'Falha ao quarentenar intents de compensação; seguem pendentes para a próxima varredura',
          );
        }
      }
      if (markerIds.length > 0) {
        try {
          const { count } = await prisma.auditLog.deleteMany({
            where: {
              id: { in: markerIds },
              tenantId: organizationId,
              entity: COMPENSATION_INTENT_ENTITY,
              action: ACTION_PENDING,
            },
          });
          recovered += count;
        } catch (err) {
          // Marcador segue PENDING conhecido (alvo já deletado).
          failed = true;
          backlogRemaining = true;
          logger.warn(
            { err, organizationId, intentIds: markerIds },
            'Falha ao remover marcadores de intents compensados; reprocessa na próxima varredura',
          );
        }
      }
      if (rows.length < RECOVERY_LIMIT) break;
    }
    backlogRemaining =
      backlogRemaining ||
      (limit > 0 && recovered >= limit) ||
      pendingScanned >= RECOVERY_SCAN_LIMIT;
    // CONFIRMED legado: orçamento próprio em bulk. Falha aqui não pode
    // desfazer nem bloquear a recuperação de órfãos acima.
    renewReservation();
    try {
      const confirmed = await prisma.auditLog.findMany({
        where: {
          tenantId: organizationId,
          entity: COMPENSATION_INTENT_ENTITY,
          action: ACTION_CONFIRMED,
          timestamp: { lt: cutoff },
        },
        orderBy: [{ timestamp: 'asc' }, { id: 'asc' }],
        take: CONFIRMED_CLEANUP_LIMIT,
        select: { id: true },
      });
      confirmedScanned += confirmed.length;
      if (confirmed.length > 0) {
        const { count } = await prisma.auditLog.deleteMany({
          where: {
            id: { in: confirmed.map((row) => row.id) },
            tenantId: organizationId,
            entity: COMPENSATION_INTENT_ENTITY,
            action: ACTION_CONFIRMED,
          },
        });
        confirmedCleaned += count;
        if (confirmed.length >= CONFIRMED_CLEANUP_LIMIT) backlogRemaining = true;
      }
    } catch (err) {
      failed = true;
      // Linhas já examinadas e não limpas = restante conhecido;
      // findMany falhando é desconhecido (só failed, backoff cheio).
      if (confirmedScanned > confirmedCleaned) backlogRemaining = true;
      logger.warn(
        { err, organizationId },
        'Falha na limpeza bulk de marcadores CONFIRMED legados; segue para a próxima varredura',
      );
    }
    // Expurgo da quarentena vencida (timestamp é o da criação do intent;
    // AuditLog não tem updatedAt, então a idade é a do marcador).
    renewReservation();
    const quarantineCutoff = new Date(
      now - (options?.quarantineRetentionMs ?? COMPENSATION_QUARANTINE_RETENTION_MS),
    );
    const { count: purged } = await prisma.auditLog.deleteMany({
      where: {
        tenantId: organizationId,
        entity: COMPENSATION_INTENT_ENTITY,
        action: ACTION_QUARANTINED,
        timestamp: { lt: quarantineCutoff },
      },
    });
    quarantinePurged += purged;
  } catch (err) {
    // Contadores parciais preservados (inclusive backlogRemaining já
    // calculado); `failed` distingue de varredura vazia.
    failed = true;
    logger.warn({ err, organizationId }, 'Falha na varredura de intents de compensação');
  }
  if (heartbeat !== undefined) clearInterval(heartbeat);
  const currentThrottle = recoveryThrottleByOrg.get(organizationId);
  if (
    !options?.force &&
    // Sem estado (podado por chamada de outra org durante varredura
    // longa) o desfecho recria a janela; com dono diferente, não toca.
    (!currentThrottle || currentThrottle.reservationId === reservationId)
  ) {
    // Desfecho define a próxima janela (só o dono da reserva: varredura
    // antiga que perdeu a janela p/ outra não apaga o estado da nova):
    // - backlog sem falha (teto) ou falha COM progresso (drenando):
    //   retry rápido de 5s, sequência de falhas zerada;
    // - falha sem progresso e com restante conhecido: backoff
    //   exponencial 5s→10s→20s→40s→60s (DB degradado/intent
    //   venenoso não é martelado a cada 5s por org);
    // - falha sem restante conhecido ou sem backlog: throttle cheio.
    // Expurgo de quarentena não conta: é alheio ao backlog restante e
    // não prova que o caminho que falhou voltou a funcionar.
    const progress = recovered + confirmedCleaned + quarantined;
    const previous = recoveryThrottleByOrg.get(organizationId)?.consecutiveFailures ?? 0;
    // Espera conta do FIM da varredura: lenta (> espera) não libera o
    // retry já na leitura seguinte nem encurta o backoff pelo início.
    const finishedAt = now + Math.max(0, Date.now() - realStartedAt);
    let consecutiveFailures = failed && progress === 0 ? previous + 1 : 0;
    if (recoveryLock && redisConfigured) {
      if (consecutiveFailures > 0) {
        // Sequência compartilhada: outra instância/restart continua
        // da contagem, não do retry rápido. Erro no Redis = piso local.
        const shared = await incrementSharedRecoveryFailures(
          organizationId,
          consecutiveFailures,
          finishedAt,
          backlogRemaining,
        );
        if (shared !== null) consecutiveFailures = shared;
      } else if (!recoveryLockLost) {
        // Progresso zera p/ todas; com posse perdida, outra instância
        // pode ter falhado depois — não apagar a contagem dela.
        await resetSharedRecoveryFailures(organizationId);
      }
    }
    let waitMs = RECOVERY_THROTTLE_MS;
    if (backlogRemaining && consecutiveFailures === 0) {
      waitMs = RECOVERY_BACKLOG_THROTTLE_MS;
    } else if (backlogRemaining) {
      waitMs = Math.min(
        RECOVERY_THROTTLE_MS,
        RECOVERY_BACKLOG_THROTTLE_MS * 2 ** (consecutiveFailures - 1),
      );
    }
    recoveryThrottleByOrg.set(organizationId, {
      nextAllowedAt: finishedAt + waitMs,
      consecutiveFailures,
    });
    // Janela compartilhada: a trava não é liberada, o TTL dela vira o
    // throttle/backoff p/ as outras instâncias (contended até vencer).
    if (recoveryLock) await recoveryLock.renew(Math.ceil(waitMs / 1_000));
  } else if (recoveryLock) {
    // Dono local diferente (janela assumida): não segurar a trava
    // compartilhada além da varredura encerrada.
    await recoveryLock.release();
  }
  return {
    recoveredOrphans: recovered,
    confirmedCleaned,
    quarantined,
    quarantinePurged,
    pendingScanned,
    confirmedScanned,
    backlogRemaining,
    throttled: false,
    failed,
  };
}
