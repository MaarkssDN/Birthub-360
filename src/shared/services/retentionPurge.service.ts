import { requestContext } from '../../lib/async-context.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';

/**
 * Prazos de retenção de logs técnicos. Os valores abaixo já existiam no código; não são prazos
 * novos. O prazo de qualquer outra tabela com dado pessoal depende de validação do controlador
 * (ver docs/lgpd/MATRIZ_RETENCAO.md).
 *
 * `AuditLog` NÃO tem política aqui: é append-only por trigger no banco
 * (migration 20261114160000_auditlog_append_only_immutability) e não pode ser purgado por DELETE.
 */
export interface RetentionPolicy {
  aiLogDays: number;
  syncLogDays: number;
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  aiLogDays: 90,
  syncLogDays: 60,
};

export interface PurgeOptions {
  organizationId?: string;
  policy?: Partial<RetentionPolicy>;
  batchSize?: number;
  sleepBetweenBatchesMs?: number;
  now?: Date;
  /**
   * Fail-closed: conta os elegíveis por tabela/tenant sem apagar nada.
   * O worker agendado nasce em dry-run (RETENTION_PURGE_DRY_RUN=true).
   */
  dryRun?: boolean;
}

/** Falha numa tabela de uma organização. `organizationId: null` = falha ao listar organizações. */
export interface PurgeFailure {
  table: string;
  organizationId: string | null;
}

export interface PurgeResult {
  deletedAILogs: number;
  deletedBitrixSyncLogs: number;
  deletedExternalCrmSyncLogs: number;
  batchesExecuted: number;
  durationMs: number;
  /** Vazio quando o ciclo inteiro funcionou. O chamador deve tratar não vazio como falha. */
  failures: PurgeFailure[];
  dryRun: boolean;
  /** Elegíveis contados em dry-run (0 fora dele; nunca é contagem de apagados). */
  eligible: {
    aiLogs: number;
    bitrixSyncLogs: number;
    externalCrmSyncLogs: number;
  };
  cutoffDates: {
    aiLog: Date;
    syncLog: Date;
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const DAY_MS = 24 * 60 * 60 * 1000;

interface BatchProgress {
  deleted: number;
  eligible: number;
  batches: number;
}

interface TableBatchPurge {
  organizationId: string;
  cutoff: Date;
  batchSize: number;
  sleepMs: number;
  findIds: (where: ExpiredWhere, take: number) => Promise<Array<{ id: string }>>;
  deleteByIds: (where: DeleteWhere) => Promise<{ count: number }>;
  countExpired: (where: ExpiredWhere) => Promise<number>;
  dryRun: boolean;
  progress: BatchProgress;
}

interface ExpiredWhere {
  organizationId: string;
  createdAt: { lt: Date };
}

interface DeleteWhere {
  id: { in: string[] };
  organizationId: string;
}

/** Apaga em lotes os registros de UMA organização mais antigos que `cutoff`. Lança em caso de erro. */
async function purgeTableInBatches(params: TableBatchPurge): Promise<void> {
  const { organizationId, cutoff, batchSize, sleepMs, progress } = params;
  if (params.dryRun) {
    progress.eligible += await params.countExpired({
      organizationId,
      createdAt: { lt: cutoff },
    });
    return;
  }
  for (;;) {
    const records = await params.findIds({ organizationId, createdAt: { lt: cutoff } }, batchSize);
    if (records.length === 0) return;

    const result = await params.deleteByIds({
      id: { in: records.map((r) => r.id) },
      organizationId,
    });
    progress.deleted += result.count;
    progress.batches++;

    if (records.length < batchSize) return;
    if (sleepMs > 0) await sleep(sleepMs);
  }
}

/**
 * Serviço de Purga e Retenção Assíncrona de Logs (DIV-AGENTE-01A-002)
 *
 * Executa deleções em fatias delimitadas (`batchSize`), intercaladas com pequenas pausas
 * (`sleepBetweenBatchesMs`), evitando contenda de lock em disco e preservando a capacidade
 * de inserções concorrentes do sistema durante a janela noturna de manutenção.
 *
 * Roda uma organização por vez dentro de `requestContext.run({ tenantId })`: `AILog` e
 * `ExternalCrmSyncLog` têm `FORCE ROW LEVEL SECURITY`, então fora do contexto de tenant o
 * `findMany`/`deleteMany` não enxerga linha alguma e o purge virava um no-op silencioso
 * (DEBT-0021). Sem `organizationId`, as organizações são listadas com `bypassRls`, o mesmo
 * padrão de `bitrixExtractionPurge.worker.ts`; os dados em si só são tocados sob o tenant.
 *
 * Linhas de `AILog` com `organizationId` nulo não pertencem a nenhum tenant e ficam fora deste
 * ciclo (ver docs/lgpd/MATRIZ_RETENCAO.md).
 *
 * Falhas por tabela/organização não interrompem o ciclo, mas são devolvidas em `failures`.
 */
export async function executeRetentionPurge(options: PurgeOptions = {}): Promise<PurgeResult> {
  const startTime = Date.now();
  const now = options.now ?? new Date();
  const batchSize = Math.max(10, Math.min(options.batchSize ?? 500, 5000));
  const sleepMs = options.sleepBetweenBatchesMs ?? 50;

  const policy: RetentionPolicy = {
    ...DEFAULT_RETENTION_POLICY,
    ...options.policy,
  };

  // Fail-closed: prazo inválido (0, negativo, NaN, fracionário) geraria cutoff
  // no futuro e apagaria registros dentro do prazo. Validar ANTES de qualquer
  // consulta — nenhum DELETE pode depender de configuração não conferida.
  for (const [field, days] of Object.entries(policy)) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw new Error(
        `[retentionPurge] Política inválida: ${field}=${days} (esperado inteiro entre 1 e 3650 dias)`,
      );
    }
  }
  if (Number.isNaN(now.getTime())) {
    throw new Error('[retentionPurge] Data de referência inválida');
  }
  if (!Number.isFinite(sleepMs) || sleepMs < 0) {
    throw new Error('[retentionPurge] sleepBetweenBatchesMs inválido');
  }
  if (options.organizationId !== undefined && !options.organizationId.trim()) {
    throw new Error('[retentionPurge] organizationId vazio');
  }
  const dryRun = options.dryRun ?? false;

  const aiCutoff = new Date(now.getTime() - policy.aiLogDays * DAY_MS);
  const syncCutoff = new Date(now.getTime() - policy.syncLogDays * DAY_MS);

  const ai: BatchProgress = { deleted: 0, eligible: 0, batches: 0 };
  const bitrix: BatchProgress = { deleted: 0, eligible: 0, batches: 0 };
  const crm: BatchProgress = { deleted: 0, eligible: 0, batches: 0 };
  const failures: PurgeFailure[] = [];

  let organizationIds: string[] = [];
  if (options.organizationId) {
    organizationIds = [options.organizationId];
  } else {
    try {
      const organizations = await requestContext.run({ bypassRls: true }, () =>
        prisma.organization.findMany({ select: { id: true } }),
      );
      organizationIds = organizations.map((o) => o.id);
    } catch (err) {
      logger.warn({ err }, '[retentionPurge] Falha ao listar organizações');
      failures.push({ table: 'Organization', organizationId: null });
    }
  }

  for (const organizationId of organizationIds) {
    await requestContext.run({ tenantId: organizationId }, async () => {
      const tables: Array<{ table: string; purge: () => Promise<void> }> = [
        {
          table: 'AILog',
          purge: () =>
            purgeTableInBatches({
              organizationId,
              cutoff: aiCutoff,
              batchSize,
              sleepMs,
              progress: ai,
              findIds: (where, take) =>
                prisma.aILog.findMany({ where, select: { id: true }, take }),
              deleteByIds: (where) => prisma.aILog.deleteMany({ where }),
              countExpired: (where) => prisma.aILog.count({ where }),
              dryRun,
            }),
        },
        {
          table: 'BitrixSyncLog',
          purge: () =>
            purgeTableInBatches({
              organizationId,
              cutoff: syncCutoff,
              batchSize,
              sleepMs,
              progress: bitrix,
              findIds: (where, take) =>
                prisma.bitrixSyncLog.findMany({ where, select: { id: true }, take }),
              deleteByIds: (where) => prisma.bitrixSyncLog.deleteMany({ where }),
              countExpired: (where) => prisma.bitrixSyncLog.count({ where }),
              dryRun,
            }),
        },
        {
          table: 'ExternalCrmSyncLog',
          purge: () =>
            purgeTableInBatches({
              organizationId,
              cutoff: syncCutoff,
              batchSize,
              sleepMs,
              progress: crm,
              findIds: (where, take) =>
                prisma.externalCrmSyncLog.findMany({ where, select: { id: true }, take }),
              deleteByIds: (where) => prisma.externalCrmSyncLog.deleteMany({ where }),
              countExpired: (where) => prisma.externalCrmSyncLog.count({ where }),
              dryRun,
            }),
        },
      ];

      for (const { table, purge } of tables) {
        try {
          await purge();
        } catch (err) {
          logger.warn({ err, table, organizationId }, '[retentionPurge] Falha na purga de tabela');
          failures.push({ table, organizationId });
        }
      }
    });
  }

  const durationMs = Date.now() - startTime;
  const summary = {
    deletedAILogs: ai.deleted,
    deletedBitrixSyncLogs: bitrix.deleted,
    deletedExternalCrmSyncLogs: crm.deleted,
    batchesExecuted: ai.batches + bitrix.batches + crm.batches,
    durationMs,
    organizationId: options.organizationId ?? 'all',
    failures: failures.length,
    dryRun,
    eligibleAILogs: ai.eligible,
    eligibleBitrixSyncLogs: bitrix.eligible,
    eligibleExternalCrmSyncLogs: crm.eligible,
  };

  if (failures.length > 0) {
    logger.warn(summary, '[retentionPurge] Ciclo de purga concluído COM FALHAS.');
  } else {
    logger.info(summary, '[retentionPurge] Ciclo de purga concluído com sucesso.');
  }

  return {
    deletedAILogs: ai.deleted,
    deletedBitrixSyncLogs: bitrix.deleted,
    deletedExternalCrmSyncLogs: crm.deleted,
    batchesExecuted: summary.batchesExecuted,
    durationMs,
    failures,
    dryRun,
    eligible: {
      aiLogs: ai.eligible,
      bitrixSyncLogs: bitrix.eligible,
      externalCrmSyncLogs: crm.eligible,
    },
    cutoffDates: {
      aiLog: aiCutoff,
      syncLog: syncCutoff,
    },
  };
}
