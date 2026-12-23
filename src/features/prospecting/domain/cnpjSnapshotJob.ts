/**
 * Fiação do job mensal do snapshot CNPJ (desenho Ravi 40, fatia F2).
 *
 * Liga a fonte de staging à rotina pura de `cnpjSnapshot.ts` com as regras
 * de operação: idempotência por competência (reexecutar o mês já publicado
 * é no-op), falha da fonte gera alerta P1 e o snapshot anterior continua
 * servindo — nunca zero silencioso — e o alerta da rotina é despachado ao
 * sink injetado (Central de Notificações/e-mail na fiação real).
 *
 * Não registra agendamento nem baixa arquivo: fonte, store e sink são
 * injetados. O adaptador Prisma, o download mensal da Receita e o cron são
 * fatias seguintes, com decisão própria.
 */
import {
  runSnapshotRoutine,
  type SnapshotAlert,
  type SnapshotRowStats,
  type SnapshotStore,
  type ValidationThresholds,
} from './cnpjSnapshot.js';

export interface SnapshotStagingBatch {
  competencia: string;
  hash: string;
  stats: SnapshotRowStats;
}

export interface CnpjSnapshotJobDeps {
  store: SnapshotStore;
  /** Carrega o lote de staging (arquivo sintético nos testes). */
  loadStaging: () => Promise<SnapshotStagingBatch>;
  /** Despacha alerta (P1/P2) ao canal configurado. */
  alertSink: (alert: SnapshotAlert) => Promise<void>;
  thresholds?: ValidationThresholds;
  idFactory?: (competencia: string) => string;
}

export interface CnpjSnapshotJobReport {
  outcome: 'published' | 'skipped' | 'rejected' | 'source_failed';
  competencia: string | null;
  activeCompetencia: string | null;
  alert: SnapshotAlert | null;
  detail: string;
}

export async function runCnpjSnapshotJob(
  deps: CnpjSnapshotJobDeps,
): Promise<CnpjSnapshotJobReport> {
  const activeBefore = await deps.store.getActive();

  let batch: SnapshotStagingBatch;
  try {
    batch = await deps.loadStaging();
  } catch (err) {
    const alert: SnapshotAlert = {
      severity: 'P1',
      competencia: activeBefore?.competencia ?? 'desconhecida',
      reason: `fonte do snapshot CNPJ indisponível: ${err instanceof Error ? err.message : 'erro'}`,
    };
    await deps.alertSink(alert);
    return {
      outcome: 'source_failed',
      competencia: null,
      activeCompetencia: activeBefore?.competencia ?? null,
      alert,
      detail: 'snapshot anterior continua servindo',
    };
  }

  if (activeBefore && activeBefore.competencia >= batch.competencia) {
    return {
      outcome: 'skipped',
      competencia: batch.competencia,
      activeCompetencia: activeBefore.competencia,
      alert: null,
      detail: 'competência já publicada; reexecução é no-op',
    };
  }

  const result = await runSnapshotRoutine(deps.store, {
    id: deps.idFactory?.(batch.competencia) ?? `snapshot-${batch.competencia}`,
    competencia: batch.competencia,
    hash: batch.hash,
    stats: batch.stats,
    thresholds: deps.thresholds,
  });

  if (result.alert) await deps.alertSink(result.alert);

  const activeAfter = await deps.store.getActive();
  return {
    outcome: result.published ? 'published' : 'rejected',
    competencia: batch.competencia,
    activeCompetencia: activeAfter?.competencia ?? null,
    alert: result.alert,
    detail: result.published
      ? 'novo snapshot publicado atomicamente'
      : 'validação reprovada; snapshot anterior continua servindo',
  };
}
