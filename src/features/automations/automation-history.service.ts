import { createHash } from 'node:crypto';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { cacheConnection, redisConfigured } from '../../lib/queue/redis.js';
import { sanitizeAuditPayload } from '../../lib/security/auditSanitizer.js';

/**
 * União Clara×Dex do histórico: success/failed + não-execuções estruturadas
 * (duplicado/ciclo/circuit aberto/rate-limit/kill-switch/evento).
 * Um só `reason` para todos os skips — integração sem tradução.
 */
export type AutomationExecutionStatus =
  | 'success'
  | 'failed'
  | 'skipped_circuit_open'
  | 'skipped_rate_limited'
  | 'skipped_cycle'
  | 'blocked_cycle'
  | 'skipped_duplicate'
  | 'skipped_tenant_mismatch'
  | 'skipped_unsupported_trigger'
  | 'skipped_cap_exceeded'
  | 'skipped_disabled';

export interface AutomationExecutionHistoryInput {
  /**
   * Regra carregada que executou/foi pulada. `null` nos skips de evento sem regra
   * carregada (divergência de tenant, trigger não suportado, teto de regras): o fato
   * é do disparo, não de uma regra — inventar um id poluiria a leitura por regra.
   */
  automationId: string | null;
  automationName: string | null;
  organizationId: string;
  correlationId: string;
  trigger: string;
  entity: string;
  entityId: string;
  action: string | null;
  actionConfig?: unknown;
  status: AutomationExecutionStatus;
  /** Hash do claim Redis deste disparo; permite correlacionar DLQ/replay manual sem expor o evento. */
  idempotencyKey?: string;
  /** Resultado do claim (`claimed`/`duplicate`/`unavailable`). */
  claim?: 'claimed' | 'duplicate' | 'unavailable';
  /** Motivo estruturado de não-execução (skip), sem depender só do log. */
  reason?: string;
  startedAt: Date;
  finishedAt: Date;
  retryCount?: number;
  error?: unknown;
  /** Motivo estruturado de não-execução (duplicado/ciclo/circuit/rate-limit), sem depender só do log. */
  reason?: string;
  /**
   * Snapshot sanitizado do `AutomationEvent.data` que disparou esta execução (status/owner/campos
   * derivados como `daysSinceLastInteraction` para regras de estagnação — ver
   * `stagnation-scanner.service.ts`). Sem isto não havia como auditar, depois do fato, COM QUE
   * dado a regra decidiu disparar — só o resultado (sucesso/falha).
   */
  eventData?: unknown;
}

/**
 * Bound de volume dos skips de REPLAY (duplicado/ciclo): replay em massa do mesmo
 * disparo gerava um AuditLog por repetição, sem teto — o fato auditável é a
 * ocorrência e sua magnitude, não N linhas idênticas. Amostragem determinística
 * por fingerprint (tenant+regra+status+entidade+chave/cadeia): grava a 1ª e
 * cada 100ª ocorrência na janela, com `occurrenceCount` e quantas foram
 * suprimidas desde o último registro. A CAUDA da janela (ex.: replay para em
 * 150) ganha um registro de fechamento (`closing: true`) na expiração, com a
 * contagem final — sem isso as ocorrências após a última amostra sumiam sem
 * magnitude na trilha. Contador distribuído no Redis (Lua INCR+PEXPIRE só na
 * 1ª, cauda final gravada por janela e claim atômico do fechamento entre
 * instâncias); fallback em memória por instância sem Redis. Redis e memória
 * usam a MESMA fase de janela (bucket de 60s do relógio): sem isso, a
 * transição Redis↔memória no meio da janela mudava o `expiresAt`, os ids
 * determinísticos divergiam e amostra/fechamento duplicavam. Deploy com
 * versões mistas: instância antiga grava amostra/fechamento com id pela
 * expiração arbitrária legada (ou cuid, pré-id determinístico) e a nova com a
 * identidade canônica — antes de gravar o canônico, a nova procura o registro
 * legado da mesma janela no AuditLog e não duplica; fechamento em memória com
 * evidência de amostra legada aguarda o escritor antigo fechar primeiro. Na
 * corrida simultânea (legado commita depois da consulta prévia), a nova
 * reconcilia após gravar: se o legado aparecer, remove só o canônico exato.
 * Durabilidade do
 * flush (Redis): o descritor do fechamento é gravado na mesma Lua da 1ª
 * ocorrência e sobrevive 1h após a janela — se o processo que viu a cauda
 * morre antes do timer, qualquer instância recupera caudas vencidas na
 * varredura oportunística disparada por tráfego de skip amostrado (claim com
 * lease curto + marca `done` reduzem a disputa; fechamento E amostras
 * periódicas gravam com id determinístico fingerprint+janela[+contagem],
 * então escrita lenta além do lease, morte após gravar e antes do `done`,
 * retry ambíguo ou fallback em memória de outra instância na mesma janela
 * colidem na PK do AuditLog e não duplicam a linha). Sem Redis, ou sem tráfego
 * posterior para disparar a varredura, o fechamento pode se perder/atrasar —
 * worker de recuperação é do dono de filas (Pina) e contagem exata contínua
 * segue métrica (Íon).
 * Demais skips (circuit/rate/teto/trigger/tenant) são fatos distintos por
 * evento e continuam um registro por ocorrência — só o payload é minimizado.
 * Contagem exata contínua para alerta é métrica (Íon), não AuditLog.
 */
export const SKIP_REPLAY_SAMPLE_EVERY = 100;
export const SKIP_REPLAY_WINDOW_SECONDS = 60;
const SKIP_REPLAY_WINDOW_MS = SKIP_REPLAY_WINDOW_SECONDS * 1000;

const SKIP_COUNTER_KEY_PREFIX = 'automation:skip-history:';
// Hash-tag {fingerprint}: contador, cauda e claim da mesma janela caem no
// mesmo slot (Lua multi-chave seguro também em cluster).
const skipCounterKey = (fingerprint: string) => `${SKIP_COUNTER_KEY_PREFIX}{${fingerprint}}`;
const skipTailKey = (fingerprint: string, expiresAt: number) =>
  `${SKIP_COUNTER_KEY_PREFIX}{${fingerprint}}:tail:${expiresAt}`;
const skipFlushClaimKey = (fingerprint: string, expiresAt: number) =>
  `${SKIP_COUNTER_KEY_PREFIX}{${fingerprint}}:flush:${expiresAt}`;
const skipDescriptorKey = (fingerprint: string, expiresAt: number) =>
  `${SKIP_COUNTER_KEY_PREFIX}{${fingerprint}}:descriptor:${expiresAt}`;
// Cauda + descritor sobrevivem 1h após a janela: tempo para deploy/restart e
// tráfego posterior dispararem a recuperação do fechamento.
const SKIP_TAIL_GRACE_MS = 60 * 60_000;
// Lease curto do claim: se o detentor morre antes de gravar, outra instância
// assume após o lease; quem grava marca `done` com a graça inteira.
const SKIP_FLUSH_CLAIM_MS = 30_000;
// Janela alinhada ao bucket do relógio do Redis (não "60s da 1ª ocorrência"):
// o fallback em memória usa o mesmo bucket do relógio local, então a transição
// Redis↔memória dentro do bucket enxerga o mesmo expiresAt e os ids
// determinísticos colidem em vez de duplicar. Skew que atravessa a virada do
// bucket ainda separa as janelas (residual declarado). Janela legada criada
// antes do alinhamento mantém o TTL dela até expirar (≤60s); a identidade
// canônica abaixo ainda deduplica a transição dentro do bucket da 1ª
// ocorrência legada.
const SKIP_COUNTER_SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local window = tonumber(ARGV[1])
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
local expiry
if count == 1 or ttl < 0 then
  expiry = (math.floor(now / window) + 1) * window
  ttl = expiry - now
  redis.call('PEXPIRE', KEYS[1], ttl)
else
  expiry = now + ttl
end
redis.call('SET', ARGV[2] .. expiry, count, 'PX', ttl + ${SKIP_TAIL_GRACE_MS})
if count == 1 then
  redis.call('SET', ARGV[3] .. expiry, ARGV[4], 'PX', ttl + ${SKIP_TAIL_GRACE_MS})
end
return {count, expiry}
`;
// Claim atômico do fechamento: só uma instância grava a cauda da janela.
// Retorna a contagem final da cauda, 0 se a cauda sumiu, -1 se outra
// instância está gravando (lease vigente), -2 se o fechamento já foi gravado,
// -3 se pelo relógio do Redis a janela ainda não fechou (clock skew local não
// pode reivindicar cauda não-final: ocorrência tardia da mesma janela ainda
// atualizaria o tail e o fechamento precoce congelaria magnitude errada).
const SKIP_FLUSH_CLAIM_SCRIPT = `
local existing = redis.call('GET', KEYS[1])
if existing == 'done' then return -2 end
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
if now < tonumber(ARGV[1]) + 25 then return -3 end
if existing then return -1 end
redis.call('SET', KEYS[1], '1', 'PX', ${SKIP_FLUSH_CLAIM_MS})
local tail = redis.call('GET', KEYS[2])
if tail then return tonumber(tail) end
return 0
`;

/**
 * Identidade canônica da janela para ids determinísticos e cauda pendente:
 * o fim do bucket de 60s. Janela alinhada (Redis/memória) já expira no bucket;
 * janela legada do Redis (60s da 1ª ocorrência, expira dentro do bucket
 * seguinte) projeta para o fim do bucket da 1ª ocorrência — o mesmo valor que
 * o fallback em memória enxerga na transição dentro daquele bucket.
 */
function canonicalSkipWindowEnd(expiresAt: number): number {
  return Math.floor(expiresAt / SKIP_REPLAY_WINDOW_MS) * SKIP_REPLAY_WINDOW_MS;
}

/**
 * Id determinístico do fechamento (fingerprint+janela): é a trava final contra
 * duplicação. Claim/lease só coordenam quem tenta; se a escrita passa do lease,
 * o processo morre depois de gravar e antes da marca `done`, ou o retry repete
 * um create cujo commit foi ambíguo, a segunda tentativa colide na PK do
 * AuditLog (P2002) em vez de gravar um segundo fechamento idêntico.
 */
function skipClosingAuditId(fingerprint: string, expiresAt: number): string {
  return `skipclosing_${createHash('sha256')
    .update(`${fingerprint}:${canonicalSkipWindowEnd(expiresAt)}`)
    .digest('hex')}`;
}

/**
 * Id determinístico da amostra periódica (fingerprint+janela+contagem): com
 * Redis o INCR atômico já elege uma única instância por contagem, mas no
 * fallback em memória cada instância conta sozinha e elegeria a própria
 * 1ª/100ª — janela alinhada ao bucket do relógio (ver countSkipInMemory) +
 * este id fazem as amostras da mesma janela colidirem na PK (P2002 tratado
 * como já gravada) em vez de duplicarem a linha. Restart dentro da mesma
 * janela idem. A magnitude continua sendo a contagem local de quem gravou
 * primeiro — contagem global sem Redis segue impossível (Pina/outbox).
 */
function skipSampleAuditId(fingerprint: string, expiresAt: number, count: number): string {
  return `skipsample_${createHash('sha256')
    .update(`${fingerprint}:${canonicalSkipWindowEnd(expiresAt)}:${count}`)
    .digest('hex')}`;
}

/**
 * Deploy com versões mistas: a instância antiga grava amostra/fechamento com
 * id pela expiração arbitrária da janela legada (`sha256(fp:expiry[:count])`,
 * expiry dentro do bucket seguinte) ou cuid (pré-id determinístico), e a nova
 * com a identidade canônica — a PK não colide e a linha duplicaria. Antes de
 * gravar o canônico, procura o registro legado da MESMA janela: candidato no
 * AuditLog do tenant/regra com details do mesmo fingerprint e skipSampling
 * compatível, cujo id é o hash legado de alguma expiração possível da janela
 * ou cuid com timestamp compatível. Best effort: falha da consulta não bloqueia
 * o registro (duplicação volta a ser possível, como antes desta trava).
 */
function isLegacySkipAuditId(
  id: string,
  fingerprint: string,
  windowEnd: number,
  writtenAt: number,
  count?: number,
): boolean {
  const prefix = count === undefined ? 'skipclosing_' : 'skipsample_';
  if (!id.startsWith(prefix)) return false;
  // Fechamento legado só é gravado depois da expiração arbitrária: expirações
  // candidatas são anteriores ao timestamp da linha (candidato da janela
  // anterior, gravado antes do fim deste bucket, nem entra na busca) e a
  // busca descendente acerta em poucas tentativas no caso comum (gravado logo
  // após expirar). Amostra legada é gravada dentro da janela, antes de
  // expirar, no máximo 60s antes da expiração.
  const maxExpiry =
    count === undefined
      ? Math.min(windowEnd + SKIP_REPLAY_WINDOW_MS - 1, writtenAt)
      : Math.min(windowEnd + SKIP_REPLAY_WINDOW_MS - 1, writtenAt + SKIP_REPLAY_WINDOW_MS);
  const minExpiry = count === undefined ? windowEnd + 1 : Math.max(windowEnd + 1, writtenAt + 1);
  for (let expiry = maxExpiry; expiry >= minExpiry; expiry--) {
    const candidate = `${prefix}${createHash('sha256')
      .update(
        count === undefined ? `${fingerprint}:${expiry}` : `${fingerprint}:${expiry}:${count}`,
      )
      .digest('hex')}`;
    if (candidate === id) return true;
  }
  return false;
}

async function findLegacySkipRecord(
  input: AutomationExecutionHistoryInput,
  fingerprint: string,
  windowEnd: number,
  closing: boolean,
  count?: number,
): Promise<boolean> {
  const canonicalId = closing
    ? skipClosingAuditId(fingerprint, windowEnd)
    : skipSampleAuditId(fingerprint, windowEnd, count ?? 1);
  try {
    const rows = await prisma.auditLog.findMany({
      where: {
        tenantId: input.organizationId,
        entity: 'Automation',
        entityId: input.automationId ?? `event:${input.entity}:${input.entityId}`,
        action: 'AUTOMATION_EXECUTION',
        timestamp: { gte: new Date(windowEnd - SKIP_REPLAY_WINDOW_MS) },
        details: { contains: closing ? '"closing":true' : '"closing":false' },
      },
      orderBy: { timestamp: 'desc' },
      take: 100,
      select: { id: true, details: true, timestamp: true },
    });
    for (const row of rows) {
      if (row.id === canonicalId || !row.details) continue;
      let details: Record<string, unknown>;
      try {
        details = JSON.parse(row.details) as Record<string, unknown>;
      } catch {
        continue;
      }
      const sampling = details.skipSampling as Record<string, unknown> | null | undefined;
      if (
        !sampling ||
        sampling.closing !== closing ||
        (count !== undefined && sampling.occurrenceCount !== count) ||
        details.automationId !== input.automationId ||
        details.status !== input.status ||
        details.trigger !== input.trigger.slice(0, 200) ||
        details.entity !== input.entity ||
        details.entityId !== input.entityId ||
        (details.idempotencyKey ?? '') !== (input.idempotencyKey ?? '') ||
        (details.reason ?? null) !== (input.reason?.slice(0, MAX_STRING_LENGTH) ?? null)
      ) {
        continue;
      }
      if (isLegacySkipAuditId(row.id, fingerprint, windowEnd, row.timestamp.getTime(), count))
        return true;
      // Pré-id determinístico (cuid): só o timestamp separa esta janela da
      // anterior — amostra legada nasce dentro do bucket; fechamento legado,
      // depois do fim dele (expiração arbitrária é posterior ao bucket).
      const writtenAt = row.timestamp.getTime();
      const isDeterministicId =
        row.id.startsWith('skipclosing_') || row.id.startsWith('skipsample_');
      if (!isDeterministicId) {
        if (
          closing
            ? writtenAt > windowEnd
            : writtenAt >= windowEnd - SKIP_REPLAY_WINDOW_MS && writtenAt < windowEnd
        ) {
          return true;
        }
      }
    }
  } catch (err: any) {
    logger.warn(
      { err, fingerprint, windowEnd, closing },
      'Falha ao procurar registro legado de skip de automação; gravando sem a trava de versões mistas.',
    );
  }
  return false;
}

const skipMemoryState = new Map<string, { count: number; expiresAt: number }>();
const SKIP_MEMORY_MAX_KEYS = 10_000;

interface PendingSkipTail {
  input: AutomationExecutionHistoryInput;
  fingerprint: string;
  /** Magnitude conhecida nesta instância: redisCount + memoryCount. */
  count: number;
  source: 'redis' | 'memory' | 'mixed';
  /** Fim canônico do bucket (identidade da janela). */
  expiresAt: number;
  /** Expiração real da janela no Redis (chaves de cauda/descritor/claim). */
  redisExpiresAt?: number;
  /**
   * Contagens por fonte na mesma janela: cada ocorrência cai numa fonte só,
   * então na transição Redis↔memória os conjuntos são disjuntos e a soma é
   * o piso da magnitude — `max` subcontaria as ocorrências do outro lado.
   */
  redisCount: number;
  memoryCount: number;
  /** Quando o timer de fechamento dispara (≥ expiração real conhecida). */
  flushAt: number;
  timer?: ReturnType<typeof setTimeout>;
  claimedCount?: number;
  claimedSuppressed?: number;
  /** Fechamento em memória já aguardou o escritor legado (versões mistas). */
  legacyDeferred?: boolean;
  attempts: number;
  flushing?: boolean;
}

function pendingSkipSource(pending: PendingSkipTail): PendingSkipTail['source'] {
  if (pending.redisCount > 0 && pending.memoryCount > 0) return 'mixed';
  return pending.redisExpiresAt !== undefined ? 'redis' : 'memory';
}

const pendingSkipTails = new Map<string, PendingSkipTail>();
let lastSkipRecoveryAt = 0;
let skipRecoveryInFlight: Promise<number> | undefined;

export function __resetAutomationSkipHistoryForTests(): void {
  skipMemoryState.clear();
  for (const pending of pendingSkipTails.values()) {
    if (pending.timer) clearTimeout(pending.timer);
  }
  pendingSkipTails.clear();
  for (const reconciliation of legacySkipReconciliations.values()) {
    if (reconciliation.timer) clearTimeout(reconciliation.timer);
  }
  legacySkipReconciliations.clear();
  lastSkipRecoveryAt = 0;
  skipRecoveryInFlight = undefined;
}

interface LegacySkipReconciliation {
  input: AutomationExecutionHistoryInput;
  fingerprint: string;
  windowEnd: number;
  closing: boolean;
  count?: number;
  canonicalId: string;
  deadline: number;
  attempt: number;
  timer?: ReturnType<typeof setTimeout>;
}

const legacySkipReconciliations = new Map<string, LegacySkipReconciliation>();
// Corrida simultânea legado×canônico: o escritor antigo não coopera com
// nenhuma trava nova (sem schema/unique composto), então check-then-create
// sozinho perde se o legado commita depois da consulta prévia. A reconciliação
// reconfere logo após gravar o canônico e em retries com backoff até o fim da
// graça da janela; se o legado aparecer, remove somente o canônico exato
// (id determinístico + tenant/entidade), deixando a linha legada como a única
// da janela/contagem. Processo que morre antes do retry, legado que só grava
// após a graça ou fora dos 100 candidatos da consulta seguem duplicando —
// fechamento durável é worker/outbox (Pina) e leitura sem dupla contagem é
// Ayla, ambos MOD-04.
const SKIP_LEGACY_RECONCILE_DELAYS_MS = [1_000, 5_000, 30_000, 65_000, 300_000];

async function reconcileLegacySkipRecord(state: LegacySkipReconciliation): Promise<void> {
  state.timer = undefined;
  try {
    if (
      await findLegacySkipRecord(
        state.input,
        state.fingerprint,
        state.windowEnd,
        state.closing,
        state.count,
      )
    ) {
      const deleted = await prisma.auditLog.deleteMany({
        where: {
          id: state.canonicalId,
          tenantId: state.input.organizationId,
          entity: 'Automation',
          entityId:
            state.input.automationId ?? `event:${state.input.entity}:${state.input.entityId}`,
          action: 'AUTOMATION_EXECUTION',
        },
      });
      logger.warn(
        {
          fingerprint: state.fingerprint,
          windowEnd: state.windowEnd,
          closing: state.closing,
          occurrenceCount: state.count,
          deleted: deleted.count,
        },
        'Registro legado de skip apareceu após a gravação canônica; canônico duplicado removido.',
      );
      legacySkipReconciliations.delete(state.canonicalId);
      return;
    }
  } catch (err: any) {
    logger.warn(
      { err, fingerprint: state.fingerprint, windowEnd: state.windowEnd, closing: state.closing },
      'Falha na reconciliação de skip legado×canônico; nova tentativa agendada.',
    );
  }
  if (Date.now() >= state.deadline) {
    legacySkipReconciliations.delete(state.canonicalId);
    return;
  }
  const delay =
    SKIP_LEGACY_RECONCILE_DELAYS_MS[
      Math.min(state.attempt, SKIP_LEGACY_RECONCILE_DELAYS_MS.length - 1)
    ];
  state.attempt += 1;
  state.timer = setTimeout(
    () => void reconcileLegacySkipRecord(state),
    Math.min(delay, Math.max(0, state.deadline - Date.now())),
  );
  state.timer.unref?.();
}

async function scheduleLegacySkipReconciliation(
  input: AutomationExecutionHistoryInput,
  fingerprint: string,
  windowEnd: number,
  closing: boolean,
  count?: number,
): Promise<void> {
  const canonicalId = closing
    ? skipClosingAuditId(fingerprint, windowEnd)
    : skipSampleAuditId(fingerprint, windowEnd, count ?? 1);
  if (legacySkipReconciliations.has(canonicalId)) return;
  if (legacySkipReconciliations.size >= SKIP_MEMORY_MAX_KEYS) {
    const oldestKey = legacySkipReconciliations.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = legacySkipReconciliations.get(oldestKey);
      if (oldest?.timer) clearTimeout(oldest.timer);
      legacySkipReconciliations.delete(oldestKey);
      logger.warn(
        'Bound de reconciliações legado×canônico de skips atingido; reconciliação mais antiga descartada.',
      );
    }
  }
  const state: LegacySkipReconciliation = {
    input: { ...input, actionConfig: undefined, eventData: undefined, error: undefined },
    fingerprint,
    windowEnd,
    closing,
    count,
    canonicalId,
    deadline: windowEnd + SKIP_TAIL_GRACE_MS,
    attempt: 0,
  };
  legacySkipReconciliations.set(canonicalId, state);
  // Primeira reconferência imediata: pega o legado que commitou durante a
  // escrita canônica, sem esperar o primeiro retry.
  await reconcileLegacySkipRecord(state);
}

/** Descritor durável do fechamento: só o fato de magnitude, sem snapshots/erro. */
function serializeSkipDescriptor(input: AutomationExecutionHistoryInput): string {
  return JSON.stringify({
    automationId: input.automationId,
    automationName: input.automationName,
    organizationId: input.organizationId,
    correlationId: input.correlationId,
    trigger: input.trigger,
    entity: input.entity,
    entityId: input.entityId,
    action: input.action,
    status: input.status,
    idempotencyKey: input.idempotencyKey,
    claim: input.claim,
    reason: input.reason,
    retryCount: input.retryCount ?? 0,
    startedAt: input.startedAt.toISOString(),
    finishedAt: input.finishedAt.toISOString(),
  });
}

function parseSkipDescriptor(raw: string): AutomationExecutionHistoryInput | undefined {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const str = (value: unknown) => (typeof value === 'string' ? value : undefined);
    const strOrNull = (value: unknown) =>
      value === null || typeof value === 'string' ? (value as string | null) : undefined;
    const status = str(data.status);
    const startedAt = new Date(str(data.startedAt) ?? '');
    const finishedAt = new Date(str(data.finishedAt) ?? '');
    const input: AutomationExecutionHistoryInput = {
      automationId: strOrNull(data.automationId) ?? null,
      automationName: strOrNull(data.automationName) ?? null,
      organizationId: str(data.organizationId) ?? '',
      correlationId: str(data.correlationId) ?? '',
      trigger: str(data.trigger) ?? '',
      entity: str(data.entity) ?? '',
      entityId: str(data.entityId) ?? '',
      action: strOrNull(data.action) ?? null,
      status: status as AutomationExecutionStatus,
      idempotencyKey: str(data.idempotencyKey),
      claim:
        data.claim === 'claimed' || data.claim === 'duplicate' || data.claim === 'unavailable'
          ? data.claim
          : undefined,
      reason: str(data.reason),
      retryCount: typeof data.retryCount === 'number' ? data.retryCount : 0,
      startedAt,
      finishedAt,
    };
    if (
      !input.organizationId ||
      !input.correlationId ||
      !status ||
      !SAMPLED_SKIP_STATUSES.has(input.status) ||
      Number.isNaN(startedAt.getTime()) ||
      Number.isNaN(finishedAt.getTime())
    ) {
      return undefined;
    }
    return input;
  } catch {
    return undefined;
  }
}

function countSkipInMemory(fingerprint: string, now: number): { count: number; expiresAt: number } {
  if (skipMemoryState.size > SKIP_MEMORY_MAX_KEYS) {
    for (const [key, entry] of skipMemoryState) {
      if (entry.expiresAt <= now) skipMemoryState.delete(key);
    }
    // Ainda cheio de chaves vivas: despeja as mais antigas (ordem de inserção)
    // para o fallback nunca crescer sem bound.
    while (skipMemoryState.size >= SKIP_MEMORY_MAX_KEYS) {
      const oldest = skipMemoryState.keys().next().value;
      if (oldest === undefined) break;
      skipMemoryState.delete(oldest);
    }
  }
  const current = skipMemoryState.get(fingerprint);
  if (!current || current.expiresAt <= now) {
    // Janela alinhada ao bucket do relógio (não "60s da 1ª ocorrência"), na
    // mesma fase da janela do Redis: instâncias em fallback de memória e a
    // transição Redis↔memória enxergam o MESMO expiresAt para a mesma janela,
    // pré-requisito dos ids determinísticos deduplicarem. Clock skew que
    // atravessa a virada do bucket ainda abre buckets vizinhos — residual
    // declarado (sem relógio compartilhado não há identidade comum).
    const expiresAt = (Math.floor(now / SKIP_REPLAY_WINDOW_MS) + 1) * SKIP_REPLAY_WINDOW_MS;
    skipMemoryState.set(fingerprint, { count: 1, expiresAt });
    return { count: 1, expiresAt };
  }
  current.count += 1;
  return { count: current.count, expiresAt: current.expiresAt };
}

async function countSkipOccurrence(
  fingerprint: string,
  input: AutomationExecutionHistoryInput,
): Promise<{ count: number; source: 'redis' | 'memory'; expiresAt: number }> {
  if (redisConfigured) {
    try {
      const reply = await cacheConnection.eval(
        SKIP_COUNTER_SCRIPT,
        1,
        skipCounterKey(fingerprint),
        String(SKIP_REPLAY_WINDOW_MS),
        `${SKIP_COUNTER_KEY_PREFIX}{${fingerprint}}:tail:`,
        `${SKIP_COUNTER_KEY_PREFIX}{${fingerprint}}:descriptor:`,
        serializeSkipDescriptor(input),
      );
      const [rawCount, rawExpiry] = Array.isArray(reply) ? reply : [reply, undefined];
      const count = Number(rawCount);
      const expiresAt = Number(rawExpiry);
      if (Number.isFinite(count) && count >= 1) {
        return {
          count,
          source: 'redis',
          // Expiração ilegível: estima o fim do bucket local (mesma fase da
          // janela alinhada) em vez de "agora+60s", que divergiria da
          // identidade da janela e duplicaria na transição.
          expiresAt: Number.isFinite(expiresAt)
            ? expiresAt
            : (Math.floor(Date.now() / SKIP_REPLAY_WINDOW_MS) + 1) * SKIP_REPLAY_WINDOW_MS,
        };
      }
      logger.warn(
        { reply },
        'Resposta inesperada do Redis no contador de skips de automação; usando fallback por instância.',
      );
    } catch (err: any) {
      logger.warn(
        { err },
        'Redis indisponível para contador de skips de automação; usando fallback por instância.',
      );
    }
  }
  return { ...countSkipInMemory(fingerprint, Date.now()), source: 'memory' };
}

function skipFingerprint(input: AutomationExecutionHistoryInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.organizationId,
        input.automationId,
        input.status,
        input.entity,
        input.entityId,
        input.trigger,
        input.idempotencyKey ?? '',
        input.reason ?? '',
      ]),
    )
    .digest('hex');
}

const SAMPLED_SKIP_STATUSES = new Set<AutomationExecutionStatus>([
  'skipped_duplicate',
  'skipped_cycle',
]);

const SENSITIVE_KEY = /(authorization|api[-_]?key|token|secret|password|webhook|cookie)/i;
const MAX_STRING_LENGTH = 500;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED_DEPTH]';
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.slice(0, MAX_STRING_LENGTH);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 100)
        .map(([key, entry]) => [
          key,
          SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitizeValue(entry, depth + 1),
        ]),
    );
  }
  return String(value).slice(0, MAX_STRING_LENGTH);
}

export function sanitizeAutomationError(error: unknown): string | null {
  if (error == null) return null;
  const raw = error instanceof Error ? error.message : String(error);
  return (
    raw
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:gsk|sk)[_-][A-Za-z0-9_-]{12,}\b/gi, '[REDACTED]')
      .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^"',\s}]+/gi, '$1=[REDACTED]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_STRING_LENGTH) || null
  );
}

interface SkipSampling {
  windowSeconds: number;
  sampleEvery: number;
  occurrenceCount: number;
  suppressedSinceLastRecord: number;
  /** `mixed`: janela atravessou transição Redis↔memória (só no fechamento). */
  source: 'redis' | 'memory' | 'mixed';
  /** Registro de fechamento da cauda da janela (não é amostra periódica). */
  closing: boolean;
}

async function writeHistory(
  input: AutomationExecutionHistoryInput,
  skipSampling?: SkipSampling,
  auditLogId?: string,
): Promise<void> {
  const isSkip = input.status.startsWith('skipped_');
  const details = {
    version: 1,
    correlationId: input.correlationId,
    automationId: input.automationId,
    automationName: input.automationName?.slice(0, 200) ?? null,
    trigger: input.trigger.slice(0, 200),
    entity: input.entity,
    entityId: input.entityId,
    action: input.action?.slice(0, 200) ?? null,
    // Skip não executou ação: snapshot de config/evento só inflava cada linha
    // (replay repetia o mesmo payload). Fato do skip = status+reason+ids+chave;
    // snapshot continua em success/failed (base do scanner de estagnação).
    actionConfigSnapshot: isSkip
      ? null
      : input.actionConfig !== undefined
        ? sanitizeValue(input.actionConfig)
        : undefined,
    eventData: isSkip
      ? null
      : input.eventData !== undefined
        ? sanitizeValue(input.eventData)
        : undefined,
    status: input.status,
    idempotencyKey: input.idempotencyKey,
    claim: input.claim,
    reason: input.reason?.slice(0, MAX_STRING_LENGTH) ?? null,
    skipSampling,
    retryCount: input.retryCount ?? 0,
    error: sanitizeAutomationError(input.error),
    startedAt: input.startedAt.toISOString(),
    finishedAt: input.finishedAt.toISOString(),
    durationMs: Math.max(0, input.finishedAt.getTime() - input.startedAt.getTime()),
  };

  await prisma.auditLog.create({
    data: {
      // Só fechamento de cauda e amostra de skip passam id (determinístico,
      // ver skipClosingAuditId/skipSampleAuditId); demais registros usam o
      // cuid default do schema.
      ...(auditLogId ? { id: auditLogId } : {}),
      action: 'AUTOMATION_EXECUTION',
      entity: 'Automation',
      // Sem regra carregada, o registro ancora no evento (namespace `event:` não
      // colide com id de automação) e `details.automationId` vai null explícito.
      entityId: input.automationId ?? `event:${input.entity}:${input.entityId}`,
      tenantId: input.organizationId,
      // Passa pelo choke point global (maskPiiInText + AUDIT_SENSITIVE_KEY) preservando
      // os limites de tamanho/profundidade já aplicados em `sanitizeValue`.
      details: JSON.stringify(sanitizeAuditPayload(details)),
    },
  });
}

function lastSampledCount(count: number): number {
  if (count <= 0) return 0;
  return count < SKIP_REPLAY_SAMPLE_EVERY
    ? 1
    : Math.floor(count / SKIP_REPLAY_SAMPLE_EVERY) * SKIP_REPLAY_SAMPLE_EVERY;
}

/**
 * Suprimidas desde a última amostra realmente eleita. Na transição
 * Redis↔memória a soma pode cruzar o limiar (50+50=100) sem nenhuma fonte ter
 * eleito a amostra 100 — derivar de `lastSampledCount(final)` suprimiria o
 * fechamento e a magnitude sumiria. A última amostra é a maior eleita por
 * qualquer fonte (ids de mesma contagem deduplicam entre fontes).
 */
function suppressedSinceLastSample(redisCount: number, memoryCount: number): number {
  const lastSampled = Math.max(lastSampledCount(redisCount), lastSampledCount(memoryCount));
  return redisCount + memoryCount - lastSampled;
}

/** Marca o fechamento como gravado e limpa descritor/cauda (best effort). */
async function markSkipTailDone(pending: PendingSkipTail): Promise<void> {
  if (pending.redisExpiresAt === undefined) return;
  try {
    await cacheConnection.set(
      skipFlushClaimKey(pending.fingerprint, pending.redisExpiresAt),
      'done',
      'PX',
      SKIP_TAIL_GRACE_MS,
    );
    await cacheConnection.del(
      skipDescriptorKey(pending.fingerprint, pending.redisExpiresAt),
      skipTailKey(pending.fingerprint, pending.redisExpiresAt),
    );
  } catch (err: any) {
    logger.warn(
      { err },
      'Falha ao limpar descritor de fechamento de skips de automação; recuperação posterior deduplica pela PK determinística.',
    );
  }
}

async function flushSkipTail(key: string): Promise<void> {
  const pending = pendingSkipTails.get(key);
  if (!pending || pending.flushing) return;
  pending.flushing = true;
  try {
    await flushSkipTailInner(key, pending);
  } finally {
    pending.flushing = false;
  }
}

async function flushSkipTailInner(key: string, pending: PendingSkipTail): Promise<void> {
  pending.timer = undefined;
  try {
    if (pending.claimedCount === undefined) {
      if (pending.redisExpiresAt !== undefined) {
        try {
          const reply = Number(
            await cacheConnection.eval(
              SKIP_FLUSH_CLAIM_SCRIPT,
              2,
              skipFlushClaimKey(pending.fingerprint, pending.redisExpiresAt),
              skipTailKey(pending.fingerprint, pending.redisExpiresAt),
              String(pending.redisExpiresAt),
            ),
          );
          if (reply === -3) {
            // Relógio local adiantado: pelo Redis a janela ainda não fechou e
            // a cauda não é final. Reagenda sem consumir tentativa.
            pending.timer = setTimeout(() => void flushSkipTail(key), 1_000);
            pending.timer.unref?.();
            return;
          }
          if (reply === -2) {
            // Fechamento já gravado por outra instância: só limpar o descritor.
            await markSkipTailDone(pending);
            pendingSkipTails.delete(key);
            return;
          }
          if (reply === -1) {
            // Outra instância está gravando (lease vigente). Se ela morrer
            // antes de gravar, o descritor permanece e a recuperação assume
            // após o lease.
            pendingSkipTails.delete(key);
            return;
          }
          // Cauda do Redis é a contagem global do lado Redis; ocorrências do
          // fallback local na mesma janela são disjuntas e somam na magnitude.
          const redisFinal =
            Number.isFinite(reply) && reply > 0
              ? Math.max(reply, pending.redisCount)
              : pending.redisCount;
          pending.claimedCount = redisFinal + pending.memoryCount;
          pending.claimedSuppressed = suppressedSinceLastSample(redisFinal, pending.memoryCount);
        } catch (err: any) {
          // Sem claim verificável, gravar a cauda local é preferível a perdê-la;
          // se outra instância já gravou o fechamento desta janela, o id
          // determinístico faz esta tentativa colidir na PK (P2002) sem duplicar.
          if (pending.count <= 0) {
            // Recuperação sem contagem local conhecida: não fechar com zero
            // nem apagar o descritor — retry/recuperação posterior assume.
            throw err;
          }
          logger.warn(
            { err },
            'Redis indisponível no claim de fechamento de skips de automação; gravando cauda local.',
          );
          pending.claimedCount = pending.count;
          pending.claimedSuppressed = suppressedSinceLastSample(
            pending.redisCount,
            pending.memoryCount,
          );
        }
      } else {
        pending.claimedCount = pending.count;
        pending.claimedSuppressed = suppressedSinceLastSample(
          pending.redisCount,
          pending.memoryCount,
        );
      }
    }
    const finalCount = pending.claimedCount;
    const suppressed = pending.claimedSuppressed ?? finalCount - lastSampledCount(finalCount);
    if (suppressed <= 0) {
      await markSkipTailDone(pending);
      pendingSkipTails.delete(key);
      return;
    }
    // Versões mistas: instância antiga pode já ter gravado o fechamento desta
    // janela com id legado (morte após gravar e antes do `done`, claim
    // indisponível ou recuperação) — não duplicar com o id canônico.
    if (await findLegacySkipRecord(pending.input, pending.fingerprint, pending.expiresAt, true)) {
      logger.warn(
        { fingerprint: pending.fingerprint, expiresAt: pending.expiresAt },
        'Fechamento legado de cauda de skips já gravado por instância antiga; fechamento canônico suprimido.',
      );
      await markSkipTailDone(pending);
      pendingSkipTails.delete(key);
      return;
    }
    // Fechamento só em memória sai no fim do bucket, ANTES do fechamento
    // legado (expiração arbitrária posterior ao bucket): com evidência de
    // amostra legada nesta janela, aguarda o escritor antigo fechar e
    // reconfere acima — sem evidência, grava já, sem atraso.
    if (
      pending.redisExpiresAt === undefined &&
      !pending.legacyDeferred &&
      Date.now() < pending.expiresAt + SKIP_REPLAY_WINDOW_MS + 1_000 &&
      (await findLegacySkipRecord(pending.input, pending.fingerprint, pending.expiresAt, false, 1))
    ) {
      pending.legacyDeferred = true;
      pending.timer = setTimeout(
        () => void flushSkipTail(key),
        pending.expiresAt + SKIP_REPLAY_WINDOW_MS + 1_000 - Date.now(),
      );
      pending.timer.unref?.();
      return;
    }
    try {
      await writeHistory(
        pending.input,
        {
          windowSeconds: SKIP_REPLAY_WINDOW_SECONDS,
          sampleEvery: SKIP_REPLAY_SAMPLE_EVERY,
          occurrenceCount: finalCount,
          suppressedSinceLastRecord: suppressed,
          source: pendingSkipSource(pending),
          closing: true,
        },
        skipClosingAuditId(pending.fingerprint, pending.expiresAt),
      );
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
      // Fechamento desta janela já gravado (outra instância venceu a corrida,
      // o lease expirou durante a escrita ou o processo anterior morreu após
      // gravar e antes do `done`): a PK determinística deduplicou — só limpar.
      logger.warn(
        { fingerprint: pending.fingerprint, expiresAt: pending.expiresAt },
        'Fechamento de cauda de skips já gravado; tentativa duplicada deduplicada pela PK.',
      );
    }
    // Corrida simultânea: fechamento legado pode ter commitado depois da
    // consulta prévia (claim indisponível/recuperação/memória) — reconcilia
    // removendo o canônico se o legado aparecer.
    await scheduleLegacySkipReconciliation(
      pending.input,
      pending.fingerprint,
      pending.expiresAt,
      true,
    );
    await markSkipTailDone(pending);
    pendingSkipTails.delete(key);
  } catch (err: any) {
    pending.attempts += 1;
    if (pending.attempts >= 3) {
      pendingSkipTails.delete(key);
      logger.warn(
        { err, attempts: pending.attempts },
        pending.redisExpiresAt !== undefined
          ? 'Falha ao gravar fechamento da cauda de skips de automação; descritor durável fica para recuperação posterior.'
          : 'Falha ao gravar fechamento da cauda de skips de automação; sem Redis, cauda perdida nesta janela.',
      );
      return;
    }
    logger.warn(
      { err, attempts: pending.attempts },
      'Falha ao gravar fechamento da cauda de skips de automação; nova tentativa agendada.',
    );
    pending.timer = setTimeout(() => void flushSkipTail(key), 5_000);
    pending.timer.unref?.();
  }
}

function scheduleSkipTail(
  input: AutomationExecutionHistoryInput,
  fingerprint: string,
  count: number,
  source: 'redis' | 'memory',
  expiresAt: number,
): void {
  // Chave pela identidade canônica: transição Redis↔memória na mesma janela
  // funde na mesma cauda pendente em vez de agendar dois fechamentos.
  const windowEnd = canonicalSkipWindowEnd(expiresAt);
  const key = `${fingerprint}:${windowEnd}`;
  const existing = pendingSkipTails.get(key);
  if (existing) {
    if (source === 'redis') {
      existing.redisCount = Math.max(existing.redisCount, count);
      existing.redisExpiresAt = Math.max(existing.redisExpiresAt ?? 0, expiresAt);
    } else {
      existing.memoryCount = Math.max(existing.memoryCount, count);
    }
    existing.count = existing.redisCount + existing.memoryCount;
    existing.source = pendingSkipSource(existing);
    // Última ocorrência vista nesta instância ancora o fechamento.
    existing.input = { ...input, actionConfig: undefined, eventData: undefined, error: undefined };
    // Janela legada do Redis pode expirar depois do bucket: o fechamento
    // espera a expiração real para a cauda do Redis estar final no claim.
    const flushAt = Math.max(windowEnd, existing.redisExpiresAt ?? 0);
    if (flushAt > existing.flushAt && !existing.flushing) {
      existing.flushAt = flushAt;
      if (existing.timer) clearTimeout(existing.timer);
      const delay = Math.max(0, flushAt - Date.now()) + 25;
      existing.timer = setTimeout(() => void flushSkipTail(key), delay);
      existing.timer.unref?.();
    }
    return;
  }
  if (pendingSkipTails.size >= SKIP_MEMORY_MAX_KEYS) {
    const oldestKey = pendingSkipTails.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = pendingSkipTails.get(oldestKey);
      if (oldest?.timer) clearTimeout(oldest.timer);
      pendingSkipTails.delete(oldestKey);
      logger.warn(
        'Bound de caudas de skips de automação atingido; timer local mais antigo descartado (descritor Redis, se houver, fica para recuperação).',
      );
    }
  }
  const flushAt = Math.max(windowEnd, source === 'redis' ? expiresAt : 0);
  const pending: PendingSkipTail = {
    // Sem snapshots/erro: fechamento é fato de magnitude, não payload.
    input: { ...input, actionConfig: undefined, eventData: undefined, error: undefined },
    fingerprint,
    count,
    source,
    expiresAt: windowEnd,
    redisExpiresAt: source === 'redis' ? expiresAt : undefined,
    redisCount: source === 'redis' ? count : 0,
    memoryCount: source === 'memory' ? count : 0,
    flushAt,
    attempts: 0,
  };
  // Pequena graça após a expiração para a última ocorrência da janela já
  // ter atualizado a cauda no Redis antes do claim.
  const delay = Math.max(0, flushAt - Date.now()) + 25;
  pending.timer = setTimeout(() => void flushSkipTail(key), delay);
  pending.timer.unref?.();
  pendingSkipTails.set(key, pending);
}

const SKIP_DESCRIPTOR_PATTERN = `${SKIP_COUNTER_KEY_PREFIX}*:descriptor:*`;
const SKIP_DESCRIPTOR_KEY_RE = new RegExp(
  `^${SKIP_COUNTER_KEY_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{([0-9a-f]{64})\\}:descriptor:(\\d+)$`,
);
const SKIP_RECOVERY_MAX_SCAN_ITERATIONS = 20;
const SKIP_RECOVERY_MAX_PER_SWEEP = 100;
const SKIP_RECOVERY_THROTTLE_MS = 60_000;

/**
 * Recupera fechamentos de cauda vencidos cujo processo dono morreu antes do
 * flush: lê os descritores duráveis no Redis e grava o fechamento via claim
 * (uma instância só; `done` evita duplicar). Retorna quantas caudas vencidas
 * foram processadas nesta varredura. Sem Redis não há o que recuperar.
 */
export async function recoverExpiredAutomationSkipTails(): Promise<number> {
  if (!redisConfigured) return 0;
  if (skipRecoveryInFlight) return skipRecoveryInFlight;
  skipRecoveryInFlight = (async () => {
    const now = Date.now();
    const expired: Array<{ fingerprint: string; expiresAt: number }> = [];
    let cursor = '0';
    for (let iteration = 0; iteration < SKIP_RECOVERY_MAX_SCAN_ITERATIONS; iteration++) {
      const [nextCursor, keys] = await cacheConnection.scan(
        cursor,
        'MATCH',
        SKIP_DESCRIPTOR_PATTERN,
        'COUNT',
        100,
      );
      cursor = String(nextCursor);
      for (const key of keys) {
        const match = SKIP_DESCRIPTOR_KEY_RE.exec(key);
        if (!match) continue;
        const expiresAt = Number(match[2]);
        if (expiresAt + 25 <= now) expired.push({ fingerprint: match[1], expiresAt });
      }
      if (cursor === '0') break;
    }
    expired.sort((a, b) => a.expiresAt - b.expiresAt);
    let processed = 0;
    for (const { fingerprint, expiresAt } of expired.slice(0, SKIP_RECOVERY_MAX_PER_SWEEP)) {
      const windowEnd = canonicalSkipWindowEnd(expiresAt);
      const key = `${fingerprint}:${windowEnd}`;
      const existing = pendingSkipTails.get(key);
      if (existing) {
        // Cauda local da mesma janela (ex.: fallback em memória): funde o
        // descritor nela para o fechamento somar as duas contagens uma vez.
        existing.redisExpiresAt = Math.max(existing.redisExpiresAt ?? 0, expiresAt);
        existing.source = pendingSkipSource(existing);
        existing.flushAt = Math.max(existing.flushAt, expiresAt);
        if (existing.timer) clearTimeout(existing.timer);
        existing.timer = undefined;
      } else {
        const raw = await cacheConnection.get(skipDescriptorKey(fingerprint, expiresAt));
        const input = raw ? parseSkipDescriptor(raw) : undefined;
        if (!input || skipFingerprint(input) !== fingerprint) {
          // Descritor sumiu/corrompido/divergente: nada auditável a recuperar.
          logger.warn(
            { fingerprint, expiresAt },
            'Descritor de fechamento de skips de automação inválido; recuperação ignorada.',
          );
          continue;
        }
        pendingSkipTails.set(key, {
          input,
          fingerprint,
          count: 0,
          source: 'redis',
          expiresAt: windowEnd,
          redisExpiresAt: expiresAt,
          redisCount: 0,
          memoryCount: 0,
          flushAt: expiresAt,
          attempts: 0,
        });
      }
      await flushSkipTail(key);
      processed += 1;
    }
    return processed;
  })();
  try {
    return await skipRecoveryInFlight;
  } finally {
    skipRecoveryInFlight = undefined;
  }
}

function maybeRecoverExpiredSkipTails(): void {
  const now = Date.now();
  if (now - lastSkipRecoveryAt < SKIP_RECOVERY_THROTTLE_MS) return;
  lastSkipRecoveryAt = now;
  void recoverExpiredAutomationSkipTails().catch((err: any) => {
    logger.warn({ err }, 'Falha na recuperação de fechamentos de skips de automação.');
  });
}

export const automationHistoryService = {
  async record(input: AutomationExecutionHistoryInput): Promise<void> {
    if (SAMPLED_SKIP_STATUSES.has(input.status)) {
      const fingerprint = skipFingerprint(input);
      const { count, source, expiresAt } = await countSkipOccurrence(fingerprint, input);
      scheduleSkipTail(input, fingerprint, count, source, expiresAt);
      // Tráfego de skip amostrado é o gatilho oportunístico da recuperação de
      // caudas órfãs (processo dono morto); throttled e fora do caminho crítico.
      if (source === 'redis') maybeRecoverExpiredSkipTails();
      if (count !== 1 && count % SKIP_REPLAY_SAMPLE_EVERY !== 0) return;
      // Versões mistas: amostra eleita no fallback em memória pode já existir
      // gravada pela instância antiga no Redis legado (id arbitrário/cuid) —
      // a PK canônica não colidiria. Com Redis, a eleição é única e a amostra
      // antiga em memória já usa o id canônico (bucket), sem esta consulta.
      if (
        source === 'memory' &&
        (await findLegacySkipRecord(
          input,
          fingerprint,
          canonicalSkipWindowEnd(expiresAt),
          false,
          count,
        ))
      ) {
        logger.warn(
          { fingerprint, expiresAt, occurrenceCount: count },
          'Amostra legada de skip já gravada por instância antiga; amostra canônica suprimida.',
        );
        return;
      }
      try {
        await writeHistory(
          input,
          {
            windowSeconds: SKIP_REPLAY_WINDOW_SECONDS,
            sampleEvery: SKIP_REPLAY_SAMPLE_EVERY,
            occurrenceCount: count,
            suppressedSinceLastRecord: count === 1 ? 0 : SKIP_REPLAY_SAMPLE_EVERY - 1,
            source,
            closing: false,
          },
          skipSampleAuditId(fingerprint, expiresAt, count),
        );
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
        // Amostra desta janela/contagem já gravada (outra instância em
        // fallback de memória elegeu a mesma contagem, ou restart dentro da
        // janela recontou): a PK determinística deduplicou — não é falha do
        // registro, a linha existe uma única vez.
        logger.warn(
          { fingerprint, expiresAt, occurrenceCount: count },
          'Amostra de skip já gravada; tentativa duplicada deduplicada pela PK.',
        );
      }
      // Corrida simultânea no fallback em memória: amostra legada pode ter
      // commitado depois da consulta prévia — reconcilia removendo a canônica
      // se a legada aparecer. Com Redis a eleição é única e a amostra antiga
      // em memória já usa o id canônico, sem reconciliação.
      if (source === 'memory') {
        await scheduleLegacySkipReconciliation(
          input,
          fingerprint,
          canonicalSkipWindowEnd(expiresAt),
          false,
          count,
        );
      }
      return;
    }
    await writeHistory(input);
  },

  /**
   * Leitura operacional do histórico (governança G4): execuções e não-execuções estruturadas (duplicado, ciclo,
   * circuit aberto, rate-limit) deixam de ser só log — rota tenant-scoped devolve os registros
   * mais recentes da regra, com teto rígido de página.
   */
  async list(
    organizationId: string,
    automationId: string,
    limit = 50,
  ): Promise<Array<Record<string, unknown>>> {
    const take = Math.min(100, Math.max(1, Math.floor(limit) || 50));
    const rows = await prisma.auditLog.findMany({
      where: {
        action: 'AUTOMATION_EXECUTION',
        entity: 'Automation',
        entityId: automationId,
        tenantId: organizationId,
      },
      orderBy: { timestamp: 'desc' },
      take,
    });
    return rows.map((row: { id: string; timestamp: Date; details: string | null }) => {
      let details: Record<string, unknown> = {};
      try {
        details = row.details ? (JSON.parse(row.details) as Record<string, unknown>) : {};
      } catch {
        details = { parseError: true };
      }
      return { id: row.id, createdAt: row.timestamp.toISOString(), ...details };
    });
  },
};
