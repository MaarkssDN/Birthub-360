/**
 * N20 — Alertas de negócio parado (42 Lívia, Squad 40).
 *
 * Motor puro de decisão: dado o estado dos deals, diz quais estão parados
 * (sem interação há X dias, com X configurável por etapa) e com que
 * severidade. Não envia notificação, não grava nada e não lê banco — a
 * fiação (job + canal) é handoff para 68 Paco / 23 Pina, e a persistência
 * da configuração por tenant é handoff para 40 Ravi.
 *
 * Por que não reusar o aging de commercial-intelligence: lá o limiar é
 * único e fixo (`STAGE_AGING_CRITICAL_DAYS`) e o resultado é agregado por
 * etapa para relatório executivo. Aqui o alerta é por negócio, com limiar
 * por etapa e chave de deduplicação para não alertar o mesmo deal a cada
 * varredura.
 */

export interface StaleDealInput {
  id: string;
  tenantId: string;
  stageId: string;
  /** Somente 'open' alerta; ganho/perdido/qualquer outro status é ignorado. */
  status: string;
  /** Última interação real com o cliente; base preferencial do cálculo. */
  lastInteractionAt: Date | null;
  /** Fallback quando nunca houve interação registrada. */
  stageEnteredAt?: Date | null;
  valueCents?: number;
  ownerId?: string | null;
}

export interface StaleDealAlertConfig {
  /** Limiar padrão em dias sem interação (padrão: 7). */
  defaultThresholdDays?: number;
  /** Limiar por etapa; etapa ausente usa o padrão. */
  thresholdDaysByStage?: Readonly<Record<string, number>>;
  /** A partir de limiar × multiplicador a severidade vira 'critical' (padrão: 2). */
  criticalMultiplier?: number;
}

export type StaleDealSeverity = 'warning' | 'critical';

export interface StaleDealAlert {
  dealId: string;
  tenantId: string;
  stageId: string;
  ownerId: string | null;
  daysWithoutInteraction: number;
  thresholdDays: number;
  severity: StaleDealSeverity;
  basis: 'lastInteraction' | 'stageEntered';
  valueCents: number;
  /**
   * Chave estável para o canal deduplicar reenvio do mesmo alerta.
   * Inclui tenant (isolamento) e severidade: escalar warning→critical
   * gera chave nova e pode alertar de novo; repetir o mesmo nível, não.
   */
  dedupKey: string;
}

export interface StaleDealEvaluation {
  alerts: StaleDealAlert[];
  /** Deals abertos sem nenhuma data utilizável — nunca viram alerta inventado. */
  skippedNoBasis: number;
  /** Deals com id/tenant/etapa vazios ou data inválida/futura. */
  skippedInvalid: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_THRESHOLD_DAYS = 365;

function assertThreshold(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 1 || value > MAX_THRESHOLD_DAYS) {
    throw new Error(
      `${label} deve ser um número entre 1 e ${MAX_THRESHOLD_DAYS} dias (recebido: ${value}).`,
    );
  }
  return value;
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function validDate(value: Date | null | undefined): Date | null {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value : null;
}

export function evaluateStaleDeals(
  deals: readonly StaleDealInput[],
  config: StaleDealAlertConfig = {},
  now: Date = new Date(),
): StaleDealEvaluation {
  if (!validDate(now)) throw new Error('now deve ser uma data válida.');
  const defaultThreshold = assertThreshold(config.defaultThresholdDays ?? 7, 'defaultThresholdDays');
  const criticalMultiplier = config.criticalMultiplier ?? 2;
  if (!Number.isFinite(criticalMultiplier) || criticalMultiplier <= 1) {
    throw new Error(`criticalMultiplier deve ser maior que 1 (recebido: ${criticalMultiplier}).`);
  }
  const byStage = new Map<string, number>();
  for (const [stageId, days] of Object.entries(config.thresholdDaysByStage ?? {})) {
    const stage = clean(stageId);
    if (!stage) throw new Error('thresholdDaysByStage não pode ter etapa vazia.');
    byStage.set(stage, assertThreshold(days, `thresholdDaysByStage["${stage}"]`));
  }

  let skippedNoBasis = 0;
  let skippedInvalid = 0;
  const byDeal = new Map<string, StaleDealAlert>();

  for (const deal of deals) {
    if (clean(deal?.status).toLowerCase() !== 'open') continue;
    const dealId = clean(deal.id);
    const tenantId = clean(deal.tenantId);
    const stageId = clean(deal.stageId);
    if (!dealId || !tenantId || !stageId) {
      skippedInvalid += 1;
      continue;
    }
    const lastInteraction = validDate(deal.lastInteractionAt);
    const stageEntered = validDate(deal.stageEnteredAt);
    const reference = lastInteraction ?? stageEntered;
    if (!reference) {
      // Sem data não há "parado há X dias" comprovável: conta e segue,
      // nunca alerta com idade inventada a partir de updatedAt/createdAt.
      skippedNoBasis += 1;
      continue;
    }
    const elapsedMs = now.getTime() - reference.getTime();
    if (elapsedMs < 0) {
      skippedInvalid += 1; // data futura = defeito de origem, não deal saudável
      continue;
    }
    const days = Math.floor(elapsedMs / DAY_MS);
    const thresholdDays = byStage.get(stageId) ?? defaultThreshold;
    if (days < thresholdDays) continue;

    const severity: StaleDealSeverity =
      days >= thresholdDays * criticalMultiplier ? 'critical' : 'warning';
    const alert: StaleDealAlert = {
      dealId,
      tenantId,
      stageId,
      ownerId: clean(deal.ownerId) || null,
      daysWithoutInteraction: days,
      thresholdDays,
      severity,
      basis: lastInteraction ? 'lastInteraction' : 'stageEntered',
      valueCents:
        typeof deal.valueCents === 'number' && Number.isSafeInteger(deal.valueCents) && deal.valueCents > 0
          ? deal.valueCents
          : 0,
      dedupKey: `stale-deal:${tenantId}:${dealId}:${stageId}:${severity}`,
    };
    // Mesmo deal repetido na entrada (join duplicado) gera um alerta só:
    // fica o mais severo / mais antigo.
    const key = `${tenantId}:${dealId}`;
    const previous = byDeal.get(key);
    if (
      !previous ||
      alert.daysWithoutInteraction > previous.daysWithoutInteraction ||
      (alert.severity === 'critical' && previous.severity !== 'critical')
    ) {
      byDeal.set(key, alert);
    }
  }

  const alerts = [...byDeal.values()].sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    if (b.daysWithoutInteraction !== a.daysWithoutInteraction) {
      return b.daysWithoutInteraction - a.daysWithoutInteraction;
    }
    if (b.valueCents !== a.valueCents) return b.valueCents - a.valueCents;
    return a.dealId.localeCompare(b.dealId);
  });

  return { alerts, skippedNoBasis, skippedInvalid };
}

export interface StaleDealAlertSummary {
  total: number;
  critical: number;
  warning: number;
  totalValueCents: number;
  byStage: Array<{ stageId: string; count: number; critical: number; valueCents: number }>;
  byOwner: Array<{ ownerId: string | null; count: number; critical: number; valueCents: number }>;
}

/** Resumo para o canal de notificação montar uma mensagem só, sem spam por deal. */
export function summarizeStaleDealAlerts(alerts: readonly StaleDealAlert[]): StaleDealAlertSummary {
  const stageMap = new Map<string, { stageId: string; count: number; critical: number; valueCents: number }>();
  const ownerMap = new Map<string, { ownerId: string | null; count: number; critical: number; valueCents: number }>();
  let critical = 0;
  let totalValueCents = 0;
  for (const alert of alerts) {
    if (alert.severity === 'critical') critical += 1;
    totalValueCents += alert.valueCents;
    const stage = stageMap.get(alert.stageId) ?? { stageId: alert.stageId, count: 0, critical: 0, valueCents: 0 };
    stage.count += 1;
    if (alert.severity === 'critical') stage.critical += 1;
    stage.valueCents += alert.valueCents;
    stageMap.set(alert.stageId, stage);
    const ownerKey = alert.ownerId ?? '';
    const owner = ownerMap.get(ownerKey) ?? { ownerId: alert.ownerId, count: 0, critical: 0, valueCents: 0 };
    owner.count += 1;
    if (alert.severity === 'critical') owner.critical += 1;
    owner.valueCents += alert.valueCents;
    ownerMap.set(ownerKey, owner);
  }
  const byCountThenValue = <T extends { count: number; valueCents: number }>(a: T, b: T) =>
    b.count - a.count || b.valueCents - a.valueCents;
  return {
    total: alerts.length,
    critical,
    warning: alerts.length - critical,
    totalValueCents,
    byStage: [...stageMap.values()].sort(byCountThenValue),
    byOwner: [...ownerMap.values()].sort(byCountThenValue),
  };
}
