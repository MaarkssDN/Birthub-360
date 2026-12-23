import { createHash } from 'node:crypto';
import { requestContext } from '../../lib/async-context.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { acquireDistributedLock } from '../../lib/queue/distributedLock.js';
import { sanitizeAuditPayload } from '../../lib/security/auditSanitizer.js';
import { startScannerLockHeartbeat } from './application/scanner-lock-heartbeat.js';
import {
  pruneAutomationCleanupPurgeInventoryTenants,
  recordAutomationCleanupPurgeInventory,
} from './automation-cleanup-metrics.js';
import {
  buildAutomationClaimToken,
  releaseAutomationTriggerClaim,
} from './automation-idempotency.service.js';
import { refundAutomationRateLimit } from './automation-rate-limit.service.js';

/**
 * Recuperação pós-restart do cleanup diferido de automações.
 *
 * O cleanup diferido em memória (`automation-redis-retry.ts`) morre com o
 * processo: restart durante outage do Redis perdia a liberação do claim e o
 * estorno da cota, que só expiravam pelo TTL/janela. Sem schema novo, o
 * descritor do cleanup pendente é persistido no AuditLog (action própria,
 * PK determinística) no momento em que o cleanup é diferido — o Postgres é o
 * suporte durável disponível quando o Redis está fora. Um processo novo
 * recupera os descritores recentes sem depender de tráfego do tenant:
 * varredura periódica do processo (trava distribuída, organizações
 * descobertas sob bypass restrito a Organization e cada tenant varrido no
 * seu próprio contexto RLS), além da recuperação oportunística por tráfego.
 * Libera o claim por compare-and-delete (token derivado do
 * correlationId, nenhuma credencial gravada) e estorna exatamente o membro
 * da cota. AuditLog é append-only (trigger de imutabilidade): resolução é
 * um marcador AUTOMATION_CLEANUP_RESOLVED, nunca DELETE do descritor.
 * Redis ainda fora, claim de outro processo ou falha mantêm o descritor
 * sem marcador para a próxima varredura, dentro da janela de relevância
 * (TTL do claim 30min, janela de cota até 60min). Fora dessa janela
 * claim/cota já expiraram naturalmente e o descritor ganha estado terminal
 * AUTOMATION_CLEANUP_EXPIRED no inventário da varredura.
 *
 * Retenção append-only: descritor e marcadores declaram a classe efêmera
 * `automation-cleanup-ephemeral` e o instante em que a recuperação deixa de
 * ser relevante (`recoveryExpiresAt`/`retentionEligibleAfter`). Isso é
 * classificação operacional para a retenção futura, NÃO autorização de
 * DELETE: expurgo físico continua exigindo decisão/migration que trate o
 * trigger de imutabilidade. Marcadores terminais são agregados por lote
 * (até RECOVERY_BATCH descritores por linha, só hashes de descritor, sem
 * correlationId) para o par descritor+marcador não dobrar o crescimento do
 * AuditLog a cada cleanup; marcadores legados por descritor seguem lidos.
 *
 * Lineage/expurgo: `inventoryAutomationCleanupPurgeCandidates` é o leitor
 * somente-leitura da classificação — só declara candidato o par completo
 * descritor terminal + todos os marcadores que o referenciam, vencida a
 * janela de retenção dos dois lados; pending sem marcador, marcador órfão/
 * ilegível e agregado segurando descritor não vencido ficam classificados
 * fora. A varredura reporta a contagem (throttled) e publica gauges
 * Prometheus do inventário (`automation-cleanup-metrics.ts`) para a
 * retenção futura decidir/alertar com evidência; nada é apagado aqui.
 *
 * Residuais declarados: processo que morre antes de persistir o descritor,
 * AuditLog indisponível no momento do diferimento, nenhum processo do motor
 * vivo/importado para rodar a varredura, descritores de versões anteriores
 * sem este registro, expurgo físico dos candidatos e leitura de marcadores
 * acima do teto de varredura seguem fora: worker/fila durável dedicado é
 * Pina/Ivo e expurgo físico/retenção é Ayla/Olavo (decisão/migration do
 * trigger de imutabilidade).
 */

export const AUTOMATION_CLEANUP_PENDING_ACTION = 'AUTOMATION_CLEANUP_PENDING';
export const AUTOMATION_CLEANUP_RESOLVED_ACTION = 'AUTOMATION_CLEANUP_RESOLVED';
export const AUTOMATION_CLEANUP_EXPIRED_ACTION = 'AUTOMATION_CLEANUP_EXPIRED';
export const AUTOMATION_CLEANUP_RETENTION_CLASS = 'automation-cleanup-ephemeral';

const RECOVERY_WINDOW_MS = 65 * 60 * 1000;
const RECOVERY_BATCH = 100;
const RECOVERY_THROTTLE_MS = 60 * 1000;
const RECOVERY_SWEEP_INTERVAL_MS = 60 * 1000;
const RECOVERY_SWEEP_LOCK_KEY = 'automation-cleanup-recovery:lock';
const RECOVERY_SWEEP_LOCK_TTL_SECONDS = 300;
const TERMINAL_MARKER_SCAN_LIMIT = 1_000;
const EXPIRED_INVENTORY_THROTTLE_MS = 60 * 60 * 1000;
const PURGE_INVENTORY_SCAN_LIMIT = 1_000;
const PURGE_INVENTORY_THROTTLE_MS = 60 * 60 * 1000;

export interface PendingAutomationCleanup {
  organizationId: string;
  automationId: string;
  correlationId: string;
  idempotencyKey?: string;
  claimDeferred: boolean;
  quotaDeferred: boolean;
  quotaMember?: string;
}

function descriptorId(cleanup: PendingAutomationCleanup): string {
  const hash = createHash('sha256')
    .update(
      [
        cleanup.organizationId,
        cleanup.automationId,
        cleanup.correlationId,
        cleanup.idempotencyKey ?? '',
        cleanup.quotaMember ?? '',
      ].join(':'),
    )
    .digest('hex');
  return `cleanup_${hash}`;
}

function resolvedMarkerId(descriptorRowId: string): string {
  return `cleanup_resolved_${descriptorRowId.replace(/^cleanup_/, '')}`;
}

function aggregateMarkerId(kind: 'resolved' | 'expired', descriptorIds: string[]): string {
  const hash = createHash('sha256')
    .update([...descriptorIds].sort().join(':'))
    .digest('hex');
  return `cleanup_${kind}_batch_${hash}`;
}

function retentionEligibleAfter(rows: Array<{ timestamp: Date }>): string {
  const latest = Math.max(...rows.map((row) => row.timestamp.getTime()));
  return new Date(latest + RECOVERY_WINDOW_MS).toISOString();
}

/**
 * Persiste o descritor durável de um cleanup diferido. Idempotente pela PK
 * determinística. Nunca lança: falha aqui mantém o cleanup em memória deste
 * processo e é declarada no log (restart volta a depender de TTL/janela).
 */
export async function persistPendingAutomationCleanup(
  cleanup: PendingAutomationCleanup,
  now: number = Date.now(),
): Promise<boolean> {
  if (!cleanup.claimDeferred && !cleanup.quotaDeferred) return true;
  try {
    await prisma.auditLog.create({
      data: {
        id: descriptorId(cleanup),
        tenantId: cleanup.organizationId,
        action: AUTOMATION_CLEANUP_PENDING_ACTION,
        entity: 'Automation',
        entityId: cleanup.automationId,
        details: JSON.stringify({
          ...(sanitizeAuditPayload({
            claimDeferred: cleanup.claimDeferred,
            quotaDeferred: cleanup.quotaDeferred,
            retentionClass: AUTOMATION_CLEANUP_RETENTION_CLASS,
            recoveryExpiresAt: new Date(now + RECOVERY_WINDOW_MS).toISOString(),
          }) as Record<string, unknown>),
          // Identificadores técnicos (UUID/SHA-256) usados na reconstrução pós-restart do
          // token de claim/membro da cota: não podem passar pela regex de telefone do
          // sanitizer, que corrompia UUIDs/hashes com 8+ dígitos decimais seguidos.
          correlationId: cleanup.correlationId,
          idempotencyKey: cleanup.idempotencyKey ?? null,
          quotaMember: cleanup.quotaMember ?? null,
        }),
        details: JSON.stringify(
          sanitizeAuditPayload({
            correlationId: cleanup.correlationId,
            idempotencyKey: cleanup.idempotencyKey ?? null,
            quotaMember: cleanup.quotaMember ?? null,
          }),
        ),
      },
    });
    return true;
  } catch (err: any) {
    if (err?.code === 'P2002') return true;
    logger.warn(
      { err, automationId: cleanup.automationId, correlationId: cleanup.correlationId },
      'Falha ao persistir descritor de cleanup de automação; cleanup segue só em memória neste processo.',
    );
    return false;
  }
}

function parseDescriptor(row: {
  id: string;
  tenantId: string;
  entityId: string | null;
  details: string | null;
}): PendingAutomationCleanup | null {
  try {
    const details = JSON.parse(row.details ?? '{}') as Record<string, unknown>;
    if (typeof details.correlationId !== 'string' || !row.entityId) return null;
    return {
      organizationId: row.tenantId,
      automationId: row.entityId,
      correlationId: details.correlationId,
      idempotencyKey:
        typeof details.idempotencyKey === 'string' ? details.idempotencyKey : undefined,
      claimDeferred: details.claimDeferred === true,
      quotaDeferred: details.quotaDeferred === true,
      quotaMember: typeof details.quotaMember === 'string' ? details.quotaMember : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * IDs de descritores já em estado terminal (resolvido/expirado). Lê o
 * marcador legado por descritor (id determinístico/`descriptorId`) e o
 * marcador agregado por lote (`descriptorIds`). Com `aggregateSince`, a
 * leitura agregada fica restrita à janela de recuperação; sem ele (inventário
 * de expirados, throttled na varredura) lê os marcadores terminais mais
 * recentes até o teto — acima dele, descritor já marcado pode ser
 * reprocessado/remarcado de forma idempotente, nunca apagado.
 */
async function loadTerminalDescriptorIds(
  organizationId: string,
  descriptorIds: string[],
  aggregateSince?: number,
): Promise<Set<string>> {
  if (descriptorIds.length === 0) return new Set();
  const markerRows = await prisma.auditLog.findMany({
    where: {
      tenantId: organizationId,
      entity: 'Automation',
      action: {
        in: [AUTOMATION_CLEANUP_RESOLVED_ACTION, AUTOMATION_CLEANUP_EXPIRED_ACTION],
      },
      ...(aggregateSince === undefined
        ? {}
        : {
            OR: [
              { id: { in: descriptorIds.map((id) => resolvedMarkerId(id)) } },
              { timestamp: { gte: new Date(aggregateSince) } },
            ],
          }),
    },
    orderBy: { timestamp: 'desc' },
    take: TERMINAL_MARKER_SCAN_LIMIT,
    select: { id: true, details: true },
  });
  if (markerRows.length >= TERMINAL_MARKER_SCAN_LIMIT) {
    logger.warn(
      { organizationId, scanned: markerRows.length },
      'Teto de leitura de marcadores terminais de cleanup atingido; reprocessamento idempotente pode ocorrer.',
    );
  }
  const terminal = new Set<string>();
  for (const marker of markerRows) {
    if (
      marker.id.startsWith('cleanup_resolved_') &&
      !marker.id.startsWith('cleanup_resolved_batch_')
    ) {
      terminal.add(`cleanup_${marker.id.replace(/^cleanup_resolved_/, '')}`);
    }
    try {
      const details = JSON.parse(marker.details ?? '{}') as Record<string, unknown>;
      if (typeof details.descriptorId === 'string') terminal.add(details.descriptorId);
      if (Array.isArray(details.descriptorIds)) {
        for (const id of details.descriptorIds) {
          if (typeof id === 'string') terminal.add(id);
        }
      }
    } catch {
      // Marcador ilegível não prova estado terminal; descritor segue elegível.
    }
  }
  return terminal;
}

async function persistAggregateTerminalMarker(input: {
  organizationId: string;
  kind: 'resolved' | 'expired';
  rows: Array<{ id: string; timestamp: Date }>;
  now: number;
}): Promise<void> {
  const descriptorIds = input.rows.map((row) => row.id);
  try {
    await prisma.auditLog.create({
      data: {
        id: aggregateMarkerId(input.kind, descriptorIds),
        tenantId: input.organizationId,
        action:
          input.kind === 'resolved'
            ? AUTOMATION_CLEANUP_RESOLVED_ACTION
            : AUTOMATION_CLEANUP_EXPIRED_ACTION,
        entity: 'Automation',
        entityId: null,
        details: JSON.stringify(
          sanitizeAuditPayload({
            descriptorIds,
            descriptorCount: descriptorIds.length,
            retentionClass: AUTOMATION_CLEANUP_RETENTION_CLASS,
            retentionEligibleAfter: retentionEligibleAfter(input.rows),
            ...(input.kind === 'resolved'
              ? { resolvedAt: new Date(input.now).toISOString() }
              : { expiredAt: new Date(input.now).toISOString() }),
          }),
        ),
      },
    });
  } catch (err: any) {
    // Mesmo lote já marcado por corrida: estado terminal já existe.
    if (err?.code !== 'P2002') throw err;
  }
}

/**
 * Coleta até RECOVERY_BATCH descritores ainda sem estado terminal, paginando
 * por cursor: pending já resolvido/expirado continua no AuditLog append-only
 * e não pode bloquear descritores atrás dele no lote mais antigo.
 */
async function collectUnmarkedPendingCleanups(
  organizationId: string,
  timestamp: { gte: Date } | { lt: Date },
  aggregateSince?: number,
) {
  const unmarked: Array<{
    id: string;
    tenantId: string;
    entityId: string | null;
    details: string | null;
    timestamp: Date;
  }> = [];
  let terminalIds: Set<string> | undefined;
  let cursorId: string | undefined;
  while (unmarked.length < RECOVERY_BATCH) {
    const rows = await prisma.auditLog.findMany({
      where: {
        tenantId: organizationId,
        action: AUTOMATION_CLEANUP_PENDING_ACTION,
        timestamp,
      },
      orderBy: { timestamp: 'asc' },
      take: RECOVERY_BATCH,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    if (rows.length === 0) break;
    terminalIds ??= await loadTerminalDescriptorIds(
      organizationId,
      rows.map((row) => row.id),
      aggregateSince,
    );
    for (const row of rows) {
      if (!terminalIds.has(row.id)) unmarked.push(row);
      if (unmarked.length >= RECOVERY_BATCH) break;
    }
    if (rows.length < RECOVERY_BATCH) break;
    cursorId = rows[rows.length - 1].id;
  }
  return unmarked;
}

/**
 * Varre os descritores recentes do tenant e tenta concluir cada cleanup.
 * Retorna quantos descritores foram resolvidos e marcados (um marcador
 * agregado por chamada, não um por descritor). Idempotente: claim já
 * ausente conta como liberado e membro já ausente como estornado pelas
 * semânticas de release/refund; claim de outro processo nunca é apagado
 * (descritor mantido até sair da janela). Morte antes do marcador agregado
 * reprocessa o lote de forma idempotente na próxima varredura.
 */
export async function recoverPendingAutomationCleanups(
  organizationId: string,
  now: number = Date.now(),
): Promise<number> {
  const cutoff = now - RECOVERY_WINDOW_MS;
  const rows = await collectUnmarkedPendingCleanups(
    organizationId,
    { gte: new Date(cutoff) },
    cutoff,
  );
  const resolvedRows: typeof rows = [];
  for (const row of rows) {
    const cleanup = parseDescriptor(row);
    if (!cleanup) continue;
    const claimDone =
      !cleanup.claimDeferred ||
      (cleanup.idempotencyKey !== undefined &&
        (await releaseAutomationTriggerClaim(
          cleanup.idempotencyKey,
          buildAutomationClaimToken(cleanup.correlationId, cleanup.idempotencyKey),
        )) === 'released');
    const quotaDone =
      !cleanup.quotaDeferred ||
      (cleanup.quotaMember !== undefined &&
        (await refundAutomationRateLimit(
          { organizationId, automationId: cleanup.automationId },
          cleanup.quotaMember,
          'redis',
        )) === 'refunded');
    if (!claimDone || !quotaDone) continue;
    resolvedRows.push(row);
  }
  if (resolvedRows.length === 0) return 0;
  await persistAggregateTerminalMarker({
    organizationId,
    kind: 'resolved',
    rows: resolvedRows,
    now,
  });
  logger.info(
    { organizationId, resolved: resolvedRows.length },
    'Cleanups de automação recuperados após restart/outage e resolução agregada marcada.',
  );
  return resolvedRows.length;
}

/**
 * Inventário terminal de descritores fora da janela de recuperação: claim/
 * cota já expiraram naturalmente, então o pending antigo ganha marcador
 * EXPIRED agregado (lote limitado) em vez de ficar pendente para sempre na
 * leitura de retenção. Não tenta liberar claim/estornar cota vencidos e não
 * apaga nada (append-only). Retorna quantos foram marcados nesta chamada.
 */
export async function inventoryExpiredAutomationCleanups(
  organizationId: string,
  now: number = Date.now(),
): Promise<number> {
  const cutoff = now - RECOVERY_WINDOW_MS;
  const expiredRows = await collectUnmarkedPendingCleanups(organizationId, {
    lt: new Date(cutoff),
  });
  if (expiredRows.length === 0) return 0;
  await persistAggregateTerminalMarker({
    organizationId,
    kind: 'expired',
    rows: expiredRows,
    now,
  });
  logger.info(
    { organizationId, expired: expiredRows.length },
    'Descritores de cleanup de automação fora da janela marcados como expirados (retenção append-only).',
  );
  return expiredRows.length;
}

export interface AutomationCleanupPurgeInventory {
  organizationId: string;
  scannedDescriptors: number;
  scannedMarkers: number;
  /** Leitura bateu o teto: contagens são piso, não retrato completo. */
  truncated: boolean;
  /** Descritores terminais vencidos cujos marcadores também são candidatos. */
  eligibleDescriptorIds: string[];
  /** Marcadores cujos descritores referenciados são todos candidatos. */
  eligibleMarkerIds: string[];
  /** Pending sem marcador terminal: nunca candidato (expirar antes). */
  blockedPending: number;
  /** Terminal ainda fora da janela ou segurado por marcador não candidato. */
  notYetEligible: number;
  /** Marcadores referenciando descritor ausente da leitura (lineage quebrada). */
  unresolvedMarkerIds: string[];
  /** Marcadores sem referência legível: estado terminal não provado. */
  unreadableMarkers: number;
  oldestEligibleAt: string | null;
}

function parseDetails(details: string | null): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(details ?? '{}') as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseTimeMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Inventário somente-leitura de candidatos a expurgo físico (lineage da
 * classe efêmera). Não apaga nem grava nada: expurgo continua exigindo
 * decisão/migration do trigger append-only (Ayla/Olavo). Candidato exige
 * par completo — descritor terminal, todos os marcadores que o referenciam
 * também candidatos e janela de retenção vencida dos dois lados
 * (`recoveryExpiresAt`/`retentionEligibleAfter` e idade do marcador) — para
 * o expurgo futuro nunca deixar marcador órfão nem apagar pending vivo.
 * Leitura limitada aos mais antigos; acima do teto, `truncated` declara
 * piso em vez de retrato completo. Saída só com hashes de descritor.
 */
export async function inventoryAutomationCleanupPurgeCandidates(
  organizationId: string,
  now: number = Date.now(),
): Promise<AutomationCleanupPurgeInventory> {
  const [descriptorRowsRaw, markerRowsRaw] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        tenantId: organizationId,
        entity: 'Automation',
        action: AUTOMATION_CLEANUP_PENDING_ACTION,
      },
      orderBy: { timestamp: 'asc' },
      take: PURGE_INVENTORY_SCAN_LIMIT + 1,
      select: { id: true, details: true, timestamp: true },
    }),
    prisma.auditLog.findMany({
      where: {
        tenantId: organizationId,
        entity: 'Automation',
        action: {
          in: [AUTOMATION_CLEANUP_RESOLVED_ACTION, AUTOMATION_CLEANUP_EXPIRED_ACTION],
        },
      },
      orderBy: { timestamp: 'asc' },
      take: PURGE_INVENTORY_SCAN_LIMIT + 1,
      select: { id: true, details: true, timestamp: true },
    }),
  ]);
  const truncated =
    descriptorRowsRaw.length > PURGE_INVENTORY_SCAN_LIMIT ||
    markerRowsRaw.length > PURGE_INVENTORY_SCAN_LIMIT;
  const descriptorRows = descriptorRowsRaw.slice(0, PURGE_INVENTORY_SCAN_LIMIT);
  const markerRows = markerRowsRaw.slice(0, PURGE_INVENTORY_SCAN_LIMIT);
  const descriptorIds = new Set(descriptorRows.map((row) => row.id));

  const refsByMarker = new Map<string, string[] | null>();
  const markersByDescriptor = new Map<string, string[]>();
  let unreadableMarkers = 0;
  for (const marker of markerRows) {
    const details = parseDetails(marker.details);
    const refs = new Set<string>();
    if (
      marker.id.startsWith('cleanup_resolved_') &&
      !marker.id.startsWith('cleanup_resolved_batch_')
    ) {
      refs.add(`cleanup_${marker.id.replace(/^cleanup_resolved_/, '')}`);
    }
    if (details) {
      if (typeof details.descriptorId === 'string') refs.add(details.descriptorId);
      if (Array.isArray(details.descriptorIds)) {
        for (const id of details.descriptorIds) {
          if (typeof id === 'string') refs.add(id);
        }
      }
    }
    if (refs.size === 0) {
      refsByMarker.set(marker.id, null);
      unreadableMarkers += 1;
      continue;
    }
    refsByMarker.set(marker.id, [...refs]);
    for (const ref of refs) {
      markersByDescriptor.set(ref, [...(markersByDescriptor.get(ref) ?? []), marker.id]);
    }
  }

  const markerById = new Map(markerRows.map((row) => [row.id, row]));
  const eligibleAtByDescriptor = new Map<string, number>();
  let blockedPending = 0;
  for (const row of descriptorRows) {
    const markerIds = markersByDescriptor.get(row.id) ?? [];
    if (markerIds.length === 0) {
      blockedPending += 1;
      continue;
    }
    const details = parseDetails(row.details);
    const retentionClass = details?.retentionClass;
    if (retentionClass !== undefined && retentionClass !== AUTOMATION_CLEANUP_RETENTION_CLASS) {
      // Classe estranha à efêmera: retenção de outro dono, nunca candidato.
      eligibleAtByDescriptor.set(row.id, Number.POSITIVE_INFINITY);
      continue;
    }
    let eligibleAt =
      parseTimeMs(details?.recoveryExpiresAt) ?? row.timestamp.getTime() + RECOVERY_WINDOW_MS;
    for (const markerId of markerIds) {
      const marker = markerById.get(markerId);
      if (!marker) continue;
      eligibleAt = Math.max(
        eligibleAt,
        marker.timestamp.getTime() + RECOVERY_WINDOW_MS,
        parseTimeMs(parseDetails(marker.details)?.retentionEligibleAfter) ?? 0,
      );
    }
    eligibleAtByDescriptor.set(row.id, eligibleAt);
  }

  // Ponto fixo do par completo: descritor só é candidato se todo marcador
  // que o referencia também for, e marcador só se todo descritor
  // referenciado (presente na leitura) também for.
  const candidateDescriptors = new Set(
    [...eligibleAtByDescriptor.entries()]
      .filter(([, eligibleAt]) => eligibleAt <= now)
      .map(([id]) => id),
  );
  const candidateMarkers = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const marker of markerRows) {
      const refs = refsByMarker.get(marker.id);
      const isCandidate =
        !!refs &&
        refs.length > 0 &&
        refs.every((ref) => descriptorIds.has(ref) && candidateDescriptors.has(ref));
      if (isCandidate && !candidateMarkers.has(marker.id)) {
        candidateMarkers.add(marker.id);
        changed = true;
      } else if (!isCandidate && candidateMarkers.delete(marker.id)) {
        changed = true;
      }
    }
    for (const descriptorId of [...candidateDescriptors]) {
      const markerIds = markersByDescriptor.get(descriptorId) ?? [];
      if (markerIds.some((markerId) => !candidateMarkers.has(markerId))) {
        candidateDescriptors.delete(descriptorId);
        changed = true;
      }
    }
  }

  const unresolvedMarkerIds = markerRows
    .filter((marker) => {
      const refs = refsByMarker.get(marker.id);
      return !!refs && refs.some((ref) => !descriptorIds.has(ref));
    })
    .map((marker) => marker.id)
    .sort();
  const eligibleDescriptorIds = [...candidateDescriptors].sort();
  const eligibleTimes = eligibleDescriptorIds
    .map((id) => eligibleAtByDescriptor.get(id))
    .filter((value): value is number => value !== undefined && Number.isFinite(value));

  return {
    organizationId,
    scannedDescriptors: descriptorRows.length,
    scannedMarkers: markerRows.length,
    truncated,
    eligibleDescriptorIds,
    eligibleMarkerIds: [...candidateMarkers].sort(),
    blockedPending,
    notYetEligible: eligibleAtByDescriptor.size - candidateDescriptors.size,
    unresolvedMarkerIds,
    unreadableMarkers,
    oldestEligibleAt: eligibleTimes.length
      ? new Date(Math.min(...eligibleTimes)).toISOString()
      : null,
  };
}

const lastRecoveryByTenant = new Map<string, number>();
const lastExpiredInventoryByTenant = new Map<string, number>();
const lastPurgeInventoryByTenant = new Map<string, number>();

export function __resetAutomationCleanupRecoveryForTests(): void {
  lastRecoveryByTenant.clear();
  lastExpiredInventoryByTenant.clear();
  lastPurgeInventoryByTenant.clear();
  stopAutomationCleanupRecoveryScheduler();
}

/**
 * Recuperação oportunística disparada por tráfego do tenant, throttled por
 * tenant. Nunca lança para o chamador: falha é logada e a próxima janela de
 * throttle tenta de novo.
 */
export async function maybeRecoverPendingAutomationCleanups(
  organizationId: string,
  now: number = Date.now(),
): Promise<void> {
  const last = lastRecoveryByTenant.get(organizationId) ?? 0;
  if (now - last < RECOVERY_THROTTLE_MS) return;
  lastRecoveryByTenant.set(organizationId, now);
  try {
    await recoverPendingAutomationCleanups(organizationId, now);
  } catch (err: any) {
    logger.warn(
      { err, organizationId },
      'Falha na recuperação oportunística de cleanups de automação; próxima janela tenta de novo.',
    );
  }
}

export interface AutomationCleanupRecoverySweepResult {
  executed: boolean;
  organizations: number;
  resolved: number;
  expired: number;
  /** Linhas (descritor+marcador) candidatas a expurgo no inventário throttled. */
  purgeCandidates: number;
  /** Tenants fora da descoberta confirmada cujas séries foram removidas. */
  prunedTenants: number;
  failures: number;
}

/**
 * Varredura global sem tráfego do tenant. A descoberta usa bypass somente
 * para Organization (allowlist de bootstrap); AuditLog/claim/cota de cada
 * tenant rodam dentro do contexto RLS daquele tenant. Trava distribuída
 * evita réplicas varrendo juntas; Redis fora é fail-closed na trava e a
 * próxima cadência tenta de novo (sem Redis não há cleanup a concluir).
 * Falha de um tenant é logada/contada e não impede os demais.
 */
export async function runAutomationCleanupRecoverySweep(
  now: number = Date.now(),
): Promise<AutomationCleanupRecoverySweepResult> {
  const lock = await acquireDistributedLock(
    RECOVERY_SWEEP_LOCK_KEY,
    RECOVERY_SWEEP_LOCK_TTL_SECONDS,
  );
  if (!lock.acquired) {
    logger.info(
      { runId: lock.runId, reason: lock.reason },
      'Varredura de cleanup de automação pulada: trava não adquirida.',
    );
    return {
      executed: false,
      organizations: 0,
      resolved: 0,
      expired: 0,
      purgeCandidates: 0,
      prunedTenants: 0,
      failures: 0,
    };
  }

  const heartbeat = startScannerLockHeartbeat(
    lock,
    RECOVERY_SWEEP_LOCK_TTL_SECONDS,
    'automation cleanup recovery',
  );
  let organizations = 0;
  let resolved = 0;
  let expired = 0;
  let purgeCandidates = 0;
  let prunedTenants = 0;
  let failures = 0;
  try {
    const rows = await requestContext.run({ bypassRls: true }, async () =>
      prisma.organization.findMany({ select: { id: true } }),
    );
    organizations = rows.length;
    // Descoberta completa e bem-sucedida é a prova de tenant morto: poda a
    // série (alerta não dispara para tenant que não existe mais) e o estado
    // de throttle em memória. Descoberta que falha cai no catch sem podar —
    // banco fora não é tenant morto.
    const activeOrganizationIds = new Set(rows.map((row) => row.id));
    prunedTenants = pruneAutomationCleanupPurgeInventoryTenants(activeOrganizationIds, now);
    for (const byTenant of [
      lastRecoveryByTenant,
      lastExpiredInventoryByTenant,
      lastPurgeInventoryByTenant,
    ]) {
      for (const tenantId of [...byTenant.keys()]) {
        if (!activeOrganizationIds.has(tenantId)) byTenant.delete(tenantId);
      }
    }
    for (const { id: organizationId } of rows) {
      heartbeat.assertOwnership();
      try {
        const tenantResult = await requestContext.run({ tenantId: organizationId }, async () => {
          const tenantResolved = await recoverPendingAutomationCleanups(organizationId, now);
          // Inventário de expirados é retenção, não recuperação: throttled
          // por tenant para não varrer marcadores a cada cadência. Lote
          // cheio não arma o throttle — backlog drena na cadência seguinte.
          let tenantExpired = 0;
          const lastInventory = lastExpiredInventoryByTenant.get(organizationId) ?? 0;
          if (now - lastInventory >= EXPIRED_INVENTORY_THROTTLE_MS) {
            tenantExpired = await inventoryExpiredAutomationCleanups(organizationId, now);
            if (tenantExpired < RECOVERY_BATCH) {
              lastExpiredInventoryByTenant.set(organizationId, now);
            } else {
              lastExpiredInventoryByTenant.delete(organizationId);
            }
          }
          // Lineage/expurgo é inventário somente-leitura para a retenção
          // futura (Ayla/Olavo): reporta candidatos, nunca apaga.
          let tenantPurgeCandidates = 0;
          const lastPurgeInventory = lastPurgeInventoryByTenant.get(organizationId) ?? 0;
          if (now - lastPurgeInventory >= PURGE_INVENTORY_THROTTLE_MS) {
            lastPurgeInventoryByTenant.set(organizationId, now);
            const inventory = await inventoryAutomationCleanupPurgeCandidates(organizationId, now);
            // Métrica sempre (inclusive zero): log condicional não alerta.
            recordAutomationCleanupPurgeInventory(inventory, now);
            tenantPurgeCandidates =
              inventory.eligibleDescriptorIds.length + inventory.eligibleMarkerIds.length;
            if (
              tenantPurgeCandidates > 0 ||
              inventory.unresolvedMarkerIds.length > 0 ||
              inventory.unreadableMarkers > 0 ||
              inventory.truncated
            ) {
              logger.info(
                {
                  organizationId,
                  purgeCandidateDescriptors: inventory.eligibleDescriptorIds.length,
                  purgeCandidateMarkers: inventory.eligibleMarkerIds.length,
                  blockedPending: inventory.blockedPending,
                  notYetEligible: inventory.notYetEligible,
                  unresolvedMarkers: inventory.unresolvedMarkerIds.length,
                  unreadableMarkers: inventory.unreadableMarkers,
                  oldestEligibleAt: inventory.oldestEligibleAt,
                  truncated: inventory.truncated,
                },
                'Inventário de lineage/expurgo de cleanup de automação (somente-leitura).',
              );
            }
          }
          return { tenantResolved, tenantExpired, tenantPurgeCandidates };
        });
        resolved += tenantResult.tenantResolved;
        expired += tenantResult.tenantExpired;
        purgeCandidates += tenantResult.tenantPurgeCandidates;
      } catch (err: any) {
        if (heartbeat.lost) throw err;
        failures += 1;
        logger.error(
          { err, runId: lock.runId, organizationId },
          'Falha ao recuperar cleanups de automação do tenant; demais tenants seguem.',
        );
      }
    }
    if (resolved > 0 || expired > 0 || purgeCandidates > 0 || prunedTenants > 0 || failures > 0) {
      logger.info(
        {
          runId: lock.runId,
          organizations,
          resolved,
          expired,
          purgeCandidates,
          prunedTenants,
          failures,
        },
        'Varredura de cleanup de automação concluída.',
      );
    }
    return {
      executed: true,
      organizations,
      resolved,
      expired,
      purgeCandidates,
      prunedTenants,
      failures,
    };
  } catch (err: any) {
    failures += 1;
    logger.error(
      { err, runId: lock.runId, organizations, resolved, expired },
      'Varredura de cleanup de automação falhou; próxima cadência tenta de novo.',
    );
    return {
      executed: true,
      organizations,
      resolved,
      expired,
      purgeCandidates,
      prunedTenants,
      failures,
    };
  } finally {
    heartbeat.stop();
    await lock.release();
  }
}

interface CleanupRecoverySchedulerState {
  stopped: boolean;
  timer?: ReturnType<typeof setTimeout>;
  inFlight?: Promise<void>;
  stop: () => void;
}

let cleanupRecoveryScheduler: CleanupRecoverySchedulerState | undefined;

function stopAutomationCleanupRecoveryScheduler(): void {
  cleanupRecoveryScheduler?.stop();
}

/**
 * Agendador em processo da varredura global: roda já na partida (restart
 * sem tráfego) e repete após cada conclusão, sem sobrepor execuções.
 * Idempotente por processo; timer unref não segura o processo vivo.
 * Erro de varredura é logado, nunca engolido nem derruba o motor.
 */
export function startAutomationCleanupRecoveryScheduler(
  options: {
    intervalMs?: number;
    runSweep?: () => Promise<AutomationCleanupRecoverySweepResult>;
  } = {},
): () => void {
  if (cleanupRecoveryScheduler && !cleanupRecoveryScheduler.stopped) {
    return cleanupRecoveryScheduler.stop;
  }
  const intervalMs = options.intervalMs ?? RECOVERY_SWEEP_INTERVAL_MS;
  const runSweep = options.runSweep ?? (() => runAutomationCleanupRecoverySweep());
  const state: CleanupRecoverySchedulerState = {
    stopped: false,
    stop: () => {
      state.stopped = true;
      if (state.timer) clearTimeout(state.timer);
      state.timer = undefined;
      if (cleanupRecoveryScheduler === state) cleanupRecoveryScheduler = undefined;
    },
  };
  cleanupRecoveryScheduler = state;

  const scheduleNext = () => {
    if (state.stopped) return;
    state.timer = setTimeout(runOnce, intervalMs);
    state.timer.unref?.();
  };
  const runOnce = () => {
    if (state.stopped || state.inFlight) return;
    state.inFlight = runSweep()
      .then(() => undefined)
      .catch((err: any) => {
        logger.error(
          { err },
          'Agendador de cleanup de automação falhou; próxima cadência tenta de novo.',
        );
      })
      .finally(() => {
        state.inFlight = undefined;
        scheduleNext();
      });
  };

  runOnce();
  return state.stop;
}
