/**
 * Dry-run sintético completo do snapshot CNPJ (Amon 43, item 10).
 *
 * Exercita, só com fixture sintética e destinatário simulado: publicação
 * de competência nova, lote reprovado mantendo o anterior
 * (keep_previous_alert), rollback para o arquivado, retenção
 * atual+anterior e alerta de staleness. Nenhuma coleta, rede, cron ou
 * envio real — alertas vão ao sink injetado.
 *
 * Severidades operacionais do dry-run: P1 = sem snapshot servindo ou
 * fonte indisponível; P2 = lote reprovado com anterior servindo;
 * P3 = staleness para o consolidado semanal.
 */
import { rollbackSnapshot, type SnapshotStore } from './cnpjSnapshot.js';
import { runCnpjSnapshotJob, type SnapshotStagingBatch } from './cnpjSnapshotJob.js';

export interface DryRunAlert {
  severity: 'P1' | 'P2' | 'P3';
  competencia: string;
  reason: string;
  /** Sempre simulado nesta fatia; envio real exige go do Marcelo. */
  recipient: 'simulado';
}

export interface SnapshotDryRunInput {
  /** Lote sintético válido da competência nova. */
  goodBatch: SnapshotStagingBatch;
  /** Lote sintético reprovável da competência seguinte. */
  badBatch: SnapshotStagingBatch;
  /** Competência corrente fictícia para o alerta de staleness (P3). */
  currentCompetencia: string;
  alertSink: (alert: DryRunAlert) => Promise<void>;
}

export interface SnapshotDryRunStep {
  step: 'publish' | 'keep_previous_alert' | 'rollback' | 'retention' | 'staleness';
  outcome: string;
  activeCompetencia: string | null;
}

export interface SnapshotDryRunReport {
  steps: SnapshotDryRunStep[];
  alerts: DryRunAlert[];
  finalActiveCompetencia: string | null;
  retainedCompetencias: string[];
}

function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export async function runSnapshotDryRun(
  store: SnapshotStore,
  input: SnapshotDryRunInput,
): Promise<SnapshotDryRunReport> {
  const alerts: DryRunAlert[] = [];
  const emit = async (alert: DryRunAlert) => {
    alerts.push(alert);
    await input.alertSink(alert);
  };
  const steps: SnapshotDryRunStep[] = [];

  // 1) Publicação da competência nova (staging → validação → slot).
  const published = await runCnpjSnapshotJob({
    store,
    loadStaging: async () => input.goodBatch,
    alertSink: async (a) => emit({ ...a, recipient: 'simulado' }),
  });
  steps.push({
    step: 'publish',
    outcome: published.outcome,
    activeCompetencia: published.activeCompetencia,
  });

  // 2) Lote reprovado: anterior continua servindo (keep_previous_alert).
  const beforeBad = await store.getActive();
  const rejected = await runCnpjSnapshotJob({
    store,
    loadStaging: async () => input.badBatch,
    alertSink: async (a) =>
      emit({
        severity: beforeBad ? 'P2' : 'P1',
        competencia: a.competencia,
        reason: a.reason,
        recipient: 'simulado',
      }),
  });
  steps.push({
    step: 'keep_previous_alert',
    outcome: rejected.outcome,
    activeCompetencia: rejected.activeCompetencia,
  });

  // 3) Rollback para o arquivado mais recente, quando houver.
  const rolled = await rollbackSnapshot(store);
  steps.push({
    step: 'rollback',
    outcome: rolled ? `republicado ${rolled.competencia}` : 'sem arquivado para rollback',
    activeCompetencia: (await store.getActive())?.competencia ?? null,
  });

  // 4) Retenção: o que restou é atual + anterior (expurgo já rodou na
  // publicação; aqui só conferimos o estado final).
  const retained = (await store.list())
    .filter((r) => r.status === 'READY' || r.status === 'ARCHIVED')
    .map((r) => r.competencia)
    .sort();
  steps.push({
    step: 'retention',
    outcome: `retidas ${retained.join(', ') || 'nenhuma'}`,
    activeCompetencia: (await store.getActive())?.competencia ?? null,
  });

  // 5) Staleness: ativo 2+ meses atrás da corrente vira P3 consolidado.
  const active = await store.getActive();
  if (active && monthsBetween(active.competencia, input.currentCompetencia) >= 2) {
    await emit({
      severity: 'P3',
      competencia: active.competencia,
      reason: `snapshot ativo ${active.competencia} defasado vs. corrente ${input.currentCompetencia}`,
      recipient: 'simulado',
    });
    steps.push({ step: 'staleness', outcome: 'alerta P3 simulado', activeCompetencia: active.competencia });
  } else {
    steps.push({
      step: 'staleness',
      outcome: 'sem defasagem',
      activeCompetencia: active?.competencia ?? null,
    });
  }

  return {
    steps,
    alerts,
    finalActiveCompetencia: active?.competencia ?? null,
    retainedCompetencias: retained,
  };
}
