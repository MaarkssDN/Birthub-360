/**
 * Motor puro do relatório geral pós-conexão (N10, 49 Malu — BI Comercial).
 * Sem rede, banco, UI ou escrita no CRM de origem: recebe registros já
 * normalizados pelo adapter + metadados de sync e devolve o diagnóstico
 * inicial (frente 03, §§5–6). Determinístico dado `now`.
 *
 * Invariantes:
 * - denominador zero / campo ausente ⇒ `null` + motivo, nunca 0 fabricado;
 * - negócio sem valor/probabilidade é excluído do forecast E contado;
 * - moedas diferentes nunca são somadas (sem câmbio configurado);
 * - `empty` (sincronizou, zero) ≠ `not_synced` (nunca sincronizou) ≠ `stale`;
 * - nenhum número é inventado para preencher a tela.
 */
import type { CrmRecord } from '../types.js';
import {
  DEFAULT_FIELD_KEYS,
  type AlertItem,
  type CurrencyTotals,
  type DashboardData,
  type ForecastData,
  type FunnelData,
  type GoalData,
  type MetricDefinition,
  type PerformanceRow,
  type PostConnectionReport,
  type PostConnectionReportInput,
  type QualityData,
  type Section,
  type SemanticFieldKeys,
  type SourceRow,
  type StageOutcome,
} from './types.js';

const DAY_MS = 86_400_000;
const MAX_DRILL_DOWN_IDS = 50;
const NO_CURRENCY = 'sem-moeda';
const NO_ASSIGNEE = 'sem-responsavel';
const NO_SOURCE = 'nao-informada';
const NO_STAGE = 'sem-etapa';

// Mesma heurística declarada do relatório de mapeamento (#1511); só é usada
// quando o outcome não veio dele. O relatório avisa nas `notes`.
const WON = /(ganho|ganhou|won|fechado.*ganho|closedwon|success|sucesso|convertido)/i;
const LOST = /(perdido|perdeu|lost|fechado.*perdido|closedlost|descartado|junk|spam)/i;

function classifyByName(labelOrId: string): StageOutcome {
  if (WON.test(labelOrId)) return 'won';
  if (LOST.test(labelOrId)) return 'lost';
  return 'open';
}

interface Opportunity {
  record: CrmRecord;
  outcome: StageOutcome;
  stageId: string;
  value: number | null;
  currency: string;
  probability: number | null;
  expectedCloseAt: number | null;
  closedAt: number | null;
  createdAt: number | null;
  lastActivityAt: number | null;
  nextActivityAt: number | null;
  stageEnteredAt: number | null;
  lossReason: string | null;
}

function pick(record: CrmRecord, keys: string[]): unknown {
  for (const key of keys) {
    const v = record.customFields?.[key];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asDateMs(v: unknown): number | null {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/** Probabilidade: 0–1 direto; >1 até 100 é lido como percentual (comum em CRM). */
function asProbability(v: unknown): number | null {
  const n = asNumber(v);
  if (n === null || n < 0) return null;
  if (n <= 1) return n;
  if (n <= 100) return n / 100;
  return null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

function addToCurrencyMap(map: Map<string, number>, currency: string, value: number): void {
  map.set(currency, (map.get(currency) ?? 0) + value);
}

function currencyList(map: Map<string, number>): Array<{ currency: string; value: number }> {
  return [...map.entries()]
    .map(([currency, value]) => ({ currency, value }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

const DEFINITIONS: MetricDefinition[] = [
  { metric: 'pipeline_aberto', definition: 'Soma do valor das oportunidades abertas, por moeda; sem valor são contadas à parte.', source: 'customFields valor/moeda mapeados' },
  { metric: 'conversao_fechados', definition: 'Ganhos ÷ (ganhos + perdidos). É conversão de fechados, não de coorte.', source: 'outcome da etapa (mapeamento)' },
  { metric: 'ciclo_medio_venda', definition: 'Mediana de (fechadoEm − criadoEm) dos ganhos com ambas as datas, em dias.', source: 'createdAt + customFields fechadoEm' },
  { metric: 'forecast_ponderado', definition: 'Σ valor × probabilidade dos abertos elegíveis; sem valor/probabilidade ficam fora e são contados.', source: 'valor + probabilidade do registro ou padrão da etapa mapeada' },
  { metric: 'cobertura_calculo_forecast', definition: 'Abertos que entraram no forecast ÷ total de abertos.', source: 'contagem de elegíveis' },
  { metric: 'cobertura_pipeline', definition: 'Aberto com fechamento previsto no período da meta ÷ meta restante, na moeda da meta.', source: 'fechamentoPrevisto + meta configurada' },
  { metric: 'projecao_ritmo', definition: 'Ganho no período + ritmo diário atual × dias restantes (dias corridos). Projeção pelo ritmo, não previsão garantida.', source: 'ganhos datados no período da meta' },
  { metric: 'conversao_estoque_etapa', definition: 'Registros na próxima etapa ÷ registros nesta etapa. Sem histórico de etapas, é estoque — não coorte.', source: 'contagem por etapa' },
  { metric: 'completude', definition: 'Preenchidos ÷ total de oportunidades, por campo crítico.', source: 'campos mapeados presentes' },
];

export function buildPostConnectionReport(input: PostConnectionReportInput): PostConnectionReport {
  const keys: SemanticFieldKeys = { ...DEFAULT_FIELD_KEYS, ...input.fieldKeys };
  const nowMs = asDateMs(input.now) ?? Date.now();
  const generatedAt = new Date(nowMs).toISOString();
  const notes: string[] = [];

  const inventoryByKind: Record<string, number> = {};
  for (const r of input.records) inventoryByKind[r.kind] = (inventoryByKind[r.kind] ?? 0) + 1;

  const stageOutcome = new Map<string, StageOutcome>();
  const stageLabel = new Map<string, string>();
  const stagePipeline = new Map<string, string | undefined>();
  const stageOrder: string[] = [];
  for (const stage of input.stages ?? []) {
    stageOutcome.set(stage.id, classifyByName(`${stage.name} ${stage.id}`));
    stageLabel.set(stage.id, stage.name);
    stagePipeline.set(stage.id, stage.pipelineId);
    stageOrder.push(stage.id);
  }
  let outcomeFromMapping = false;
  for (const stage of input.mappingReport?.stages ?? []) {
    stageOutcome.set(stage.stageId, stage.outcome);
    if (!stageLabel.has(stage.stageId)) {
      stageLabel.set(stage.stageId, stage.stageId);
      stageOrder.push(stage.stageId);
    }
    outcomeFromMapping = true;
  }
  if (!outcomeFromMapping) {
    notes.push('Ganhos/perdas inferidos do nome da etapa; confirme o mapeamento antes de usar para metas.');
  }

  const opportunities: Opportunity[] = input.records
    .filter((r) => r.kind === 'deal' || r.kind === 'lead')
    .map((record) => {
      const stageId = record.stageId ?? record.stageLabel ?? NO_STAGE;
      const outcome =
        stageOutcome.get(stageId) ?? classifyByName(`${record.stageLabel ?? ''} ${stageId}`);
      const rawCurrency = pick(record, keys.currency);
      const probability =
        asProbability(pick(record, keys.probability)) ??
        asProbability(input.stageProbabilities?.[stageId]);
      return {
        record,
        outcome,
        stageId,
        value: asNumber(pick(record, keys.value)),
        currency: typeof rawCurrency === 'string' && rawCurrency.trim() !== '' ? rawCurrency.trim().toUpperCase() : NO_CURRENCY,
        probability,
        expectedCloseAt: asDateMs(pick(record, keys.expectedCloseAt)),
        closedAt: asDateMs(pick(record, keys.closedAt)),
        createdAt: asDateMs(record.createdAt),
        lastActivityAt: asDateMs(pick(record, keys.lastActivityAt)),
        nextActivityAt: asDateMs(pick(record, keys.nextActivityAt)),
        stageEnteredAt: asDateMs(pick(record, keys.stageEnteredAt)),
        lossReason: (() => {
          const v = pick(record, keys.lossReason);
          return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
        })(),
      };
    });

  const open = opportunities.filter((o) => o.outcome === 'open');
  const won = opportunities.filter((o) => o.outcome === 'won');
  const lost = opportunities.filter((o) => o.outcome === 'lost');

  // ---- Frescor / estado geral -------------------------------------------
  const lastSyncAt = input.sync?.lastSuccessfulSyncAt ?? null;
  const lastSyncMs = asDateMs(lastSyncAt);
  const minutesSinceSync = lastSyncMs === null ? null : Math.max(0, (nowMs - lastSyncMs) / 60_000);
  const staleAfter =
    input.thresholds?.staleAfterMinutes ??
    (input.sync?.syncIntervalMinutes ? input.sync.syncIntervalMinutes * 2 : null);
  const stale = minutesSinceSync !== null && staleAfter !== null && minutesSinceSync > staleAfter;
  const partial = input.sync?.partial === true;
  if (partial) notes.push('Sincronização parcial/com erro: relatório usa o último watermark íntegro.');
  if (stale) notes.push('Dados desatualizados: última sincronização OK acima do limiar do tenant.');
  if (lastSyncMs === null && opportunities.length > 0) {
    notes.push('Frescor desconhecido: nenhuma sincronização OK registrada para esta conexão.');
  }

  const totalReported = input.totalReported ?? input.mappingReport?.totalReported ?? null;
  const isSample = totalReported !== null && totalReported > input.records.length;
  if (isSample) {
    notes.push('Relatório gerado de uma amostra de registros; contagens refletem a amostra, não o CRM inteiro.');
  }

  const state: PostConnectionReport['state'] =
    lastSyncMs === null && opportunities.length === 0
      ? 'not_synced'
      : opportunities.length === 0
        ? 'empty'
        : partial
          ? 'partial'
          : stale
            ? 'stale'
            : 'ready';

  const emptyReason =
    state === 'not_synced'
      ? 'Nenhuma sincronização concluída ainda — conecte e aguarde a primeira sincronização.'
      : 'Nenhuma oportunidade neste recorte (sincronização OK, zero registros).';

  function section<T>(build: () => Section<T>): Section<T> {
    if (opportunities.length === 0) return { state: 'empty', reason: emptyReason, data: null };
    return build();
  }
  const ok = <T>(data: T): Section<T> => ({ state: 'ok', reason: null, data });
  const unavailable = <T>(reason: string): Section<T> => ({ state: 'unavailable', reason, data: null });

  // ---- Dashboard ---------------------------------------------------------
  const dashboard = section<DashboardData>(() => {
    const byCurrencyMap = new Map<string, CurrencyTotals>();
    const ensure = (currency: string): CurrencyTotals => {
      let row = byCurrencyMap.get(currency);
      if (!row) {
        row = {
          currency, openCount: 0, openValue: null, openWithoutValue: 0,
          wonCount: 0, wonValue: null, wonWithoutValue: 0, averageWonTicket: null,
        };
        byCurrencyMap.set(currency, row);
      }
      return row;
    };
    for (const o of open) {
      const row = ensure(o.currency);
      row.openCount += 1;
      if (o.value === null) row.openWithoutValue += 1;
      else row.openValue = (row.openValue ?? 0) + o.value;
    }
    for (const o of won) {
      const row = ensure(o.currency);
      row.wonCount += 1;
      if (o.value === null) row.wonWithoutValue += 1;
      else row.wonValue = (row.wonValue ?? 0) + o.value;
    }
    for (const row of byCurrencyMap.values()) {
      const wonWithValue = row.wonCount - row.wonWithoutValue;
      row.averageWonTicket =
        row.wonValue !== null && wonWithValue > 0 ? row.wonValue / wonWithValue : null;
    }
    const cycleDays = won
      .filter((o) => o.closedAt !== null && o.createdAt !== null && o.closedAt >= o.createdAt)
      .map((o) => (o.closedAt! - o.createdAt!) / DAY_MS);
    return ok({
      opportunityCount: opportunities.length,
      openCount: open.length,
      wonCount: won.length,
      lostCount: lost.length,
      closedConversionRate: ratio(won.length, won.length + lost.length),
      medianSalesCycleDays: median(cycleDays),
      salesCycleSampleSize: cycleDays.length,
      byCurrency: [...byCurrencyMap.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    });
  });

  // ---- Forecast ----------------------------------------------------------
  const forecast = section<ForecastData>(() => {
    if (open.length === 0) return unavailable('Nenhuma oportunidade aberta para projetar.');
    const commit = input.commitStageIds ? new Set(input.commitStageIds) : null;
    const byCurrency = new Map<string, ForecastData['byCurrency'][number]>();
    const byMonth = new Map<string, { month: string; currency: string; weighted: number; count: number }>();
    let eligible = 0;
    let openWithoutExpectedClose = 0;
    for (const o of open) {
      let row = byCurrency.get(o.currency);
      if (!row) {
        row = {
          currency: o.currency, weighted: null, openPipelineValue: null,
          committedWeighted: commit ? null : null,
          eligibleCount: 0, excludedCount: 0, excludedWithoutValue: 0, excludedWithoutProbability: 0,
        };
        byCurrency.set(o.currency, row);
      }
      if (o.expectedCloseAt === null) openWithoutExpectedClose += 1;
      if (o.value !== null) row.openPipelineValue = (row.openPipelineValue ?? 0) + o.value;
      if (o.value === null || o.probability === null) {
        row.excludedCount += 1;
        if (o.value === null) row.excludedWithoutValue += 1;
        if (o.probability === null) row.excludedWithoutProbability += 1;
        continue;
      }
      eligible += 1;
      row.eligibleCount += 1;
      const weighted = o.value * o.probability;
      row.weighted = (row.weighted ?? 0) + weighted;
      if (commit?.has(o.stageId)) row.committedWeighted = (row.committedWeighted ?? 0) + weighted;
      if (o.expectedCloseAt !== null) {
        const month = new Date(o.expectedCloseAt).toISOString().slice(0, 7);
        const key = `${month}|${o.currency}`;
        const bucket = byMonth.get(key) ?? { month, currency: o.currency, weighted: 0, count: 0 };
        bucket.weighted += weighted;
        bucket.count += 1;
        byMonth.set(key, bucket);
      }
    }
    if (eligible === 0) {
      return unavailable(
        'Forecast indisponível: nenhum negócio aberto tem valor e probabilidade (do registro ou padrão da etapa mapeada).',
      );
    }
    return ok({
      byCurrency: [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
      calculationCoverageCount: ratio(eligible, open.length),
      openWithoutExpectedClose,
      byExpectedCloseMonth: [...byMonth.values()].sort(
        (a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency),
      ),
    });
  });

  // ---- Meta, cobertura e ritmo ------------------------------------------
  const goalSection = section<GoalData>(() => {
    const goal = input.goal;
    if (!goal) return unavailable('Meta não configurada — configure a meta para ver cobertura e ritmo.');
    const currency = goal.currency.trim().toUpperCase();
    const startMs = asDateMs(goal.periodStart);
    const endMs = asDateMs(goal.periodEnd);
    if (startMs === null || endMs === null || endMs <= startMs || !(goal.amount > 0)) {
      return unavailable('Meta inválida: período ou valor não permitem o cálculo.');
    }
    const wonInPeriod = won.filter(
      (o) => o.currency === currency && o.closedAt !== null && o.closedAt >= startMs && o.closedAt <= endMs,
    );
    const wonValue = wonInPeriod.reduce((sum, o) => sum + (o.value ?? 0), 0);
    const remaining = goal.amount - wonValue;
    const goalReached = remaining <= 0;
    const openInPeriod = open.filter(
      (o) => o.currency === currency && o.expectedCloseAt !== null &&
        o.expectedCloseAt >= startMs && o.expectedCloseAt <= endMs && o.value !== null,
    );
    const openInPeriodValue = openInPeriod.reduce((sum, o) => sum + o.value!, 0);
    const openNoDate = open.filter((o) => o.currency === currency && o.expectedCloseAt === null && o.value !== null);
    const elapsedDays = Math.min(Math.max((nowMs - startMs) / DAY_MS, 0), (endMs - startMs) / DAY_MS);
    const totalDays = (endMs - startMs) / DAY_MS;
    const remainingDays = Math.max(totalDays - elapsedDays, 0);
    const linearProjection =
      elapsedDays > 0 ? wonValue + (wonValue / elapsedDays) * remainingDays : null;
    const gap = linearProjection === null ? null : goal.amount - linearProjection;
    const ticketRow = dashboard.data?.byCurrency.find((c) => c.currency === currency);
    const ticket = ticketRow?.averageWonTicket ?? null;
    return ok({
      currency,
      goalAmount: goal.amount,
      wonInPeriod: wonValue,
      wonInPeriodCount: wonInPeriod.length,
      wonWithoutClosedDate: won.filter((o) => o.currency === currency && o.closedAt === null).length,
      attainmentRate: ratio(wonValue, goal.amount),
      remaining,
      goalReached,
      pipelineCoverage: goalReached ? null : ratio(openInPeriodValue, remaining),
      openWithoutExpectedCloseValue:
        openNoDate.length > 0 ? openNoDate.reduce((sum, o) => sum + o.value!, 0) : null,
      expectedPaceRate: ratio(elapsedDays, totalDays),
      linearProjection,
      gapToGoal: gap,
      dealsNeededAtAverageTicket:
        gap !== null && gap > 0 && ticket !== null && ticket > 0 ? Math.ceil(gap / ticket) : null,
    });
  });

  // ---- Alertas -----------------------------------------------------------
  const alerts = section<AlertItem[]>(() => {
    const noActivityDays = input.thresholds?.noActivityDays ?? 14;
    const anyLastActivity = opportunities.some((o) => o.lastActivityAt !== null);
    const anyNextActivity = opportunities.some((o) => o.nextActivityAt !== null);
    const anyExpectedClose = opportunities.some((o) => o.expectedCloseAt !== null);
    const make = (
      id: string, label: string, evaluable: boolean, reason: string | null,
      matches: Opportunity[],
    ): AlertItem => {
      const values = new Map<string, number>();
      for (const o of matches) if (o.value !== null) addToCurrencyMap(values, o.currency, o.value);
      return {
        id, label, evaluable, reason,
        count: evaluable ? matches.length : null,
        valueByCurrency: evaluable ? currencyList(values) : [],
        externalIds: evaluable ? matches.slice(0, MAX_DRILL_DOWN_IDS).map((o) => o.record.externalId) : [],
      };
    };
    const notMapped = 'Não avaliável — campo não mapeado ou sem dados na amostra.';
    return ok([
      make('fechamento_vencido', 'Aberto com fechamento previsto vencido', anyExpectedClose,
        anyExpectedClose ? null : notMapped,
        open.filter((o) => o.expectedCloseAt !== null && o.expectedCloseAt < nowMs)),
      make('sem_atividade', `Aberto sem atividade há mais de ${noActivityDays} dias`, anyLastActivity,
        anyLastActivity ? null : notMapped,
        open.filter((o) => o.lastActivityAt !== null && nowMs - o.lastActivityAt > noActivityDays * DAY_MS)),
      make('sem_proxima_atividade', 'Aberto sem próxima atividade', anyNextActivity,
        anyNextActivity ? null : notMapped,
        open.filter((o) => o.nextActivityAt === null)),
      make('sem_responsavel', 'Aberto sem responsável', true, null,
        open.filter((o) => !o.record.assignedToExternalId)),
      make('sem_valor', 'Aberto sem valor', true, null,
        open.filter((o) => o.value === null)),
      make('sem_data_prevista', 'Aberto sem data prevista de fechamento', anyExpectedClose,
        anyExpectedClose ? null : notMapped,
        open.filter((o) => o.expectedCloseAt === null)),
    ]);
  });

  // ---- Funil / gargalos --------------------------------------------------
  const funnel = section<FunnelData>(() => {
    const seen = new Set(stageOrder);
    for (const o of opportunities) {
      if (!seen.has(o.stageId)) {
        seen.add(o.stageId);
        stageOrder.push(o.stageId);
        stageLabel.set(o.stageId, o.record.stageLabel ?? o.stageId);
        stagePipeline.set(o.stageId, o.record.pipelineId);
      }
    }
    const stages = stageOrder.map((stageId) => {
      const inStage = opportunities.filter((o) => o.stageId === stageId);
      const values = new Map<string, number>();
      for (const o of inStage) if (o.value !== null) addToCurrencyMap(values, o.currency, o.value);
      const daysInStage = inStage
        .filter((o) => o.stageEnteredAt !== null && o.stageEnteredAt <= nowMs)
        .map((o) => (nowMs - o.stageEnteredAt!) / DAY_MS);
      return {
        stageId,
        stageLabel: stageLabel.get(stageId) ?? stageId,
        pipelineId: stagePipeline.get(stageId),
        outcome: stageOutcome.get(stageId) ?? classifyByName(stageLabel.get(stageId) ?? stageId),
        count: inStage.length,
        valueByCurrency: currencyList(values),
        withoutValue: inStage.filter((o) => o.value === null).length,
        stockConversionToNext: null as number | null,
        medianDaysInStage: median(daysInStage),
      };
    });
    for (let i = 0; i < stages.length - 1; i += 1) {
      stages[i].stockConversionToNext = ratio(stages[i + 1].count, stages[i].count);
    }
    const reasons = new Map<string, number>();
    for (const o of lost) if (o.lossReason) reasons.set(o.lossReason, (reasons.get(o.lossReason) ?? 0) + 1);
    const lostWithoutReason = lost.filter((o) => o.lossReason === null).length;
    return ok({
      stages,
      lossReasons: [...reasons.entries()]
        .map(([reason, count]) => ({ reason, count, share: ratio(count, lost.length) }))
        .sort((a, b) => b.count - a.count),
      lostWithoutReason,
      lostWithoutReasonShare: ratio(lostWithoutReason, lost.length),
    });
  });

  // ---- Performance -------------------------------------------------------
  const performance = section<PerformanceRow[]>(() => {
    const groups = new Map<string, Opportunity[]>();
    for (const o of opportunities) {
      const id = o.record.assignedToExternalId ?? NO_ASSIGNEE;
      groups.set(id, [...(groups.get(id) ?? []), o]);
    }
    const rows = [...groups.entries()].map(([assigneeId, list]) => {
      const gOpen = list.filter((o) => o.outcome === 'open');
      const gWon = list.filter((o) => o.outcome === 'won');
      const gLost = list.filter((o) => o.outcome === 'lost');
      const wonValues = new Map<string, number>();
      for (const o of gWon) if (o.value !== null) addToCurrencyMap(wonValues, o.currency, o.value);
      const weighted = new Map<string, number>();
      for (const o of gOpen) {
        if (o.value !== null && o.probability !== null) {
          addToCurrencyMap(weighted, o.currency, o.value * o.probability);
        }
      }
      const cycle = gWon
        .filter((o) => o.closedAt !== null && o.createdAt !== null && o.closedAt >= o.createdAt)
        .map((o) => (o.closedAt! - o.createdAt!) / DAY_MS);
      return {
        assigneeId,
        openCount: gOpen.length,
        wonCount: gWon.length,
        lostCount: gLost.length,
        closedConversionRate: ratio(gWon.length, gWon.length + gLost.length),
        wonValueByCurrency: currencyList(wonValues),
        weightedForecastByCurrency: currencyList(weighted),
        medianSalesCycleDays: median(cycle),
      };
    });
    rows.sort((a, b) => b.wonCount - a.wonCount || b.openCount - a.openCount);
    return ok(rows);
  });

  // ---- Origem ------------------------------------------------------------
  const sources = section<SourceRow[]>(() => {
    const groups = new Map<string, Opportunity[]>();
    for (const o of opportunities) {
      const id = o.record.sourceId ?? NO_SOURCE;
      groups.set(id, [...(groups.get(id) ?? []), o]);
    }
    const rows = [...groups.entries()].map(([sourceId, list]) => {
      const gWon = list.filter((o) => o.outcome === 'won');
      const gLost = list.filter((o) => o.outcome === 'lost');
      const wonValues = new Map<string, number>();
      for (const o of gWon) if (o.value !== null) addToCurrencyMap(wonValues, o.currency, o.value);
      return {
        sourceId,
        createdCount: list.length,
        openCount: list.filter((o) => o.outcome === 'open').length,
        wonCount: gWon.length,
        lostCount: gLost.length,
        closedConversionRate: ratio(gWon.length, gWon.length + gLost.length),
        wonValueByCurrency: currencyList(wonValues),
      };
    });
    rows.sort((a, b) => b.createdCount - a.createdCount);
    return ok(rows);
  });

  // ---- Qualidade ---------------------------------------------------------
  const quality = section<QualityData>(() => {
    const total = opportunities.length;
    const fields: Array<[string, (o: Opportunity) => boolean]> = [
      ['valor', (o) => o.value !== null],
      ['probabilidade', (o) => o.probability !== null],
      ['responsavel', (o) => Boolean(o.record.assignedToExternalId)],
      ['origem', (o) => Boolean(o.record.sourceId)],
      ['fechamento_previsto', (o) => o.expectedCloseAt !== null],
      ['proxima_atividade', (o) => o.nextActivityAt !== null],
    ];
    return ok({
      completeness: fields.map(([field, filledWhen]) => {
        const filled = opportunities.filter(filledWhen).length;
        return { field, filled, total, rate: ratio(filled, total) };
      }),
      syncErrors: input.sync?.errors ?? null,
      recordsRead: input.sync?.recordsRead ?? null,
    });
  });

  return {
    provider: input.provider,
    connectionId: input.connectionId ?? null,
    generatedAt,
    state,
    isSample,
    sampleSize: input.records.length,
    totalReported,
    freshness: {
      lastSuccessfulSyncAt: lastSyncAt,
      minutesSinceSync,
      stale,
      partial,
    },
    inventoryByKind,
    dashboard,
    forecast,
    goal: goalSection,
    alerts,
    funnel,
    performance,
    sources,
    quality,
    definitions: DEFINITIONS,
    notes,
  };
}
