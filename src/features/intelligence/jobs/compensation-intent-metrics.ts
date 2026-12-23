import client from 'prom-client';

/**
 * Métricas do tick de recuperação de intents de compensação.
 *
 * Antes, backlog/falha/teto de lotes só existiam no retorno do job e num
 * log agregado: nenhum alerta conseguia distinguir "drenou tudo" de
 * "restou backlog vencido além do teto" sem ler log. As séries abaixo são
 * atualizadas a cada tick concluído, inclusive com zero, para um tick
 * limpo apagar o retrato positivo anterior do mesmo processo.
 *
 * Gauge é por processo: réplica que não executou o tick mantém o último
 * retrato dela (ou zero inicial). Regra de alerta deve agregar com
 * `max by (state)` entre réplicas, nunca somar o mesmo tick duas vezes —
 * e só contar série com carimbo fresco da mesma instância
 * (`compensation_intent_recovery_last_timestamp_seconds`, tick de 60s,
 * guarda de 5min nas regras): réplica que tickou com backlog/falha e
 * parou de tickar congela o retrato positivo, e sem frescor o `max by`
 * seguraria o alerta para sempre mesmo com outra réplica fresca em zero.
 * 5min < `for` das regras (10m/15m), então retrato congelado nunca
 * completa a janela de disparo sozinho. Se nenhuma réplica tickar as
 * regras de gauge silenciam mesmo com acúmulo real — quem torna a
 * ausência visível são `CompensationIntentTickStale` (carimbo mais
 * fresco parado além da guarda) e `CompensationIntentTickAbsent`
 * (série some), no mesmo grupo de regras.
 * Sem rótulo de tenant de propósito: o sinal acionável aqui é o tamanho
 * do backlog do tick; a organização concreta segue no log/registro.
 * Regras em `infrastructure/observability/alert.rules.yml`
 * (grupo `birthhub-360.gateway-intent.ativos-hoje`: backlog persistente,
 * teto de lotes recorrente, falha persistente e tick parado/ausente);
 * limiares/canal seguem
 * validação do Íon 95 (observabilidade).
 */

export interface CompensationIntentRecoveryMetricsInput {
  fullSweep: boolean;
  dueBatches: number;
  dueBatchCapReached: boolean;
  organizationsProcessed: number;
  organizationsThrottled: number;
  organizationsFailed: number;
  backlogOrganizations: number;
}

function gauge<Labels extends string>(
  name: string,
  help: string,
  labelNames: readonly Labels[],
): client.Gauge<Labels> {
  return (
    (client.register.getSingleMetric(name) as client.Gauge<Labels> | undefined) ??
    new client.Gauge({ name, help, labelNames: [...labelNames] })
  );
}

function counter<Labels extends string>(
  name: string,
  help: string,
  labelNames: readonly Labels[],
): client.Counter<Labels> {
  return (
    (client.register.getSingleMetric(name) as client.Counter<Labels> | undefined) ??
    new client.Counter({ name, help, labelNames: [...labelNames] })
  );
}

export const compensationIntentRecoveryOrganizations = gauge(
  'compensation_intent_recovery_organizations',
  'Organizações do último tick de recuperação de intents de compensação, por estado (processed/backlog/failed/throttled).',
  ['state'] as const,
);

export const compensationIntentRecoveryDueBatches = gauge(
  'compensation_intent_recovery_due_batches',
  'Lotes de organizações vencidas reivindicados no último tick de recuperação de intents de compensação.',
  [] as const,
);

export const compensationIntentRecoveryDueBatchCapReached = gauge(
  'compensation_intent_recovery_due_batch_cap_reached',
  '1 quando o último tick de recuperação de intents parou no teto/orçamento de lotes com provável restante vencido; 0 caso contrário.',
  [] as const,
);

export const compensationIntentRecoveryFullSweep = gauge(
  'compensation_intent_recovery_full_sweep',
  '1 quando o último tick de recuperação de intents foi varredura completa (fallback horário ou registro indisponível); 0 no tick só de vencidas.',
  [] as const,
);

export const compensationIntentRecoveryLastTimestampSeconds = gauge(
  'compensation_intent_recovery_last_timestamp_seconds',
  'Epoch (segundos) do último tick concluído de recuperação de intents neste processo; 0 se nunca tickou. Guarda de frescor das regras de gauge contra réplica velha.',
  [] as const,
);

export const compensationIntentRecoverySweepsTotal = counter(
  'compensation_intent_recovery_sweeps_total',
  'Total de ticks concluídos de recuperação de intents de compensação, por modo (due/full).',
  ['mode'] as const,
);

export const compensationIntentRecoveryDueBatchCapReachedTotal = counter(
  'compensation_intent_recovery_due_batch_cap_reached_total',
  'Total de ticks de recuperação de intents que pararam no teto/orçamento de lotes com provável restante vencido.',
  [] as const,
);

export function recordCompensationIntentRecoverySweep(
  result: CompensationIntentRecoveryMetricsInput,
): void {
  compensationIntentRecoveryOrganizations.set(
    { state: 'processed' },
    result.organizationsProcessed,
  );
  compensationIntentRecoveryOrganizations.set({ state: 'backlog' }, result.backlogOrganizations);
  compensationIntentRecoveryOrganizations.set({ state: 'failed' }, result.organizationsFailed);
  compensationIntentRecoveryOrganizations.set(
    { state: 'throttled' },
    result.organizationsThrottled,
  );
  compensationIntentRecoveryDueBatches.set(result.dueBatches);
  compensationIntentRecoveryDueBatchCapReached.set(result.dueBatchCapReached ? 1 : 0);
  compensationIntentRecoveryFullSweep.set(result.fullSweep ? 1 : 0);
  compensationIntentRecoveryLastTimestampSeconds.set(Date.now() / 1000);
  compensationIntentRecoverySweepsTotal.inc({ mode: result.fullSweep ? 'full' : 'due' });
  if (result.dueBatchCapReached) {
    compensationIntentRecoveryDueBatchCapReachedTotal.inc();
  }
}
