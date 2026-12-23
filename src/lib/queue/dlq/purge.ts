/**
 * Expurgo de retenção da DLQ (B2-15) — payload sanitizado não vive para sempre.
 *
 * Guardas fail-closed:
 * - Dry-run por padrão: sem `execute: true` explícito, nada é apagado.
 * - Só registros QUEUE_DEAD_LETTER mais antigos que a retenção; auditoria de
 *   replay (QUEUE_DEAD_LETTER_REPLAY) nunca entra no expurgo.
 * - Retenção mínima de 7 dias e lote com teto: parâmetro inválido não vira
 *   "apagar tudo" nem loop sem fim.
 * - Cliente injetado: agendamento/kill-switch são do chamador (retenção LGPD
 *   é de Olavo 15; este módulo é só o mecanismo seguro da DLQ).
 */

export interface DeadLetterPurgeClient {
  auditLog: {
    findMany(args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
      orderBy?: Record<string, string>;
      take: number;
    }): Promise<Array<Record<string, unknown>>>;
    deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
  };
}

export interface DeadLetterPurgeResult {
  dryRun: boolean;
  cutoff: Date;
  candidates: number;
  deleted: number;
  hasMore: boolean;
}

const MIN_RETENTION_DAYS = 7;
const DEFAULT_RETENTION_DAYS = 90;
const BATCH_MAX = 1_000;

export async function purgeExpiredDeadLetters(
  client: DeadLetterPurgeClient,
  input: { retentionDays?: number; batchSize?: number; execute?: boolean; now?: Date } = {},
): Promise<DeadLetterPurgeResult> {
  const retentionDays = Number.isFinite(input.retentionDays)
    ? Math.max(MIN_RETENTION_DAYS, Math.floor(input.retentionDays as number))
    : DEFAULT_RETENTION_DAYS;
  const batchSize = Number.isFinite(input.batchSize)
    ? Math.min(BATCH_MAX, Math.max(1, Math.floor(input.batchSize as number)))
    : 500;
  const now =
    input.now instanceof Date && !Number.isNaN(input.now.getTime()) ? input.now : new Date();
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const dryRun = input.execute !== true;

  const rows = await client.auditLog.findMany({
    where: { action: 'QUEUE_DEAD_LETTER', timestamp: { lt: cutoff } },
    select: { id: true },
    orderBy: { timestamp: 'asc' },
    take: batchSize + 1,
  });

  const batch = rows.slice(0, batchSize);
  let deleted = 0;
  if (!dryRun && batch.length > 0) {
    const result = await client.auditLog.deleteMany({
      where: {
        id: { in: batch.map((r) => String(r.id)) },
        action: 'QUEUE_DEAD_LETTER',
        timestamp: { lt: cutoff },
      },
    });
    deleted = result.count;
  }

  return { dryRun, cutoff, candidates: batch.length, deleted, hasMore: rows.length > batchSize };
}
