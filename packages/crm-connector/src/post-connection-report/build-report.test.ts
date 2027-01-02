import { describe, expect, it } from 'vitest';
import type { CrmRecord } from '../types.js';
import { buildPostConnectionReport } from './build-report.js';

// Fixture 100% sintética e rotulada — nenhum dado real, nenhum PII.
const NOW = '2027-01-16T12:00:00.000Z';
const STAGES = [
  { id: 'novo', name: 'Novo' },
  { id: 'proposta', name: 'Proposta' },
  { id: 'ganho', name: 'Ganho' },
  { id: 'perdido', name: 'Perdido' },
];

function deal(partial: Partial<CrmRecord> & { externalId: string }): CrmRecord {
  return {
    kind: 'deal',
    provider: 'sintetico',
    connectionId: 'conn-teste',
    title: `Negócio sintético ${partial.externalId}`,
    customFields: {},
    ...partial,
  };
}

const RECORDS: CrmRecord[] = [
  deal({ externalId: 'o1', stageId: 'proposta', assignedToExternalId: 'u1', sourceId: 'site',
    createdAt: '2027-01-02T00:00:00.000Z',
    customFields: { valor: 4000, moeda: 'BRL', probabilidade: 0.25, fechamentoPrevisto: '2027-01-20T00:00:00.000Z', ultimaAtividadeEm: '2027-01-01T00:00:00.000Z' } }),
  deal({ externalId: 'o2', stageId: 'novo', assignedToExternalId: 'u1', sourceId: 'site',
    createdAt: '2027-01-03T00:00:00.000Z',
    customFields: { valor: 2000, moeda: 'BRL', fechamentoPrevisto: '2027-01-25T00:00:00.000Z', proximaAtividadeEm: '2027-01-18T00:00:00.000Z' } }),
  deal({ externalId: 'o3', stageId: 'novo', createdAt: '2027-01-04T00:00:00.000Z',
    customFields: { probabilidade: 0.5 } }),
  deal({ externalId: 'o4', stageId: 'proposta', assignedToExternalId: 'u2', sourceId: 'indicacao',
    createdAt: '2027-01-05T00:00:00.000Z',
    customFields: { valor: 1000, moeda: 'USD', probabilidade: 50, fechamentoPrevisto: '2027-02-10T00:00:00.000Z' } }),
  deal({ externalId: 'w1', stageId: 'ganho', assignedToExternalId: 'u1', sourceId: 'site',
    createdAt: '2027-01-01T00:00:00.000Z',
    customFields: { valor: 3000, moeda: 'BRL', fechadoEm: '2027-01-11T00:00:00.000Z' } }),
  deal({ externalId: 'w2', stageId: 'ganho', assignedToExternalId: 'u1', sourceId: 'site',
    createdAt: '2026-12-22T00:00:00.000Z',
    customFields: { valor: 1000, moeda: 'BRL', fechadoEm: '2027-01-05T00:00:00.000Z' } }),
  deal({ externalId: 'l1', stageId: 'perdido', assignedToExternalId: 'u2', sourceId: 'site',
    customFields: { valor: 500, moeda: 'BRL', motivoPerda: 'preco' } }),
  deal({ externalId: 'l2', stageId: 'perdido', assignedToExternalId: 'u2', sourceId: 'site',
    customFields: { valor: 700, moeda: 'BRL' } }),
  { kind: 'contact', externalId: 'c1', provider: 'sintetico', connectionId: 'conn-teste',
    title: 'Contato sintético', customFields: {} },
];

function baseReport() {
  return buildPostConnectionReport({
    provider: 'sintetico',
    connectionId: 'conn-teste',
    records: RECORDS,
    stages: STAGES,
    sync: { lastSuccessfulSyncAt: '2027-01-16T11:50:00.000Z', syncIntervalMinutes: 60, recordsRead: 9, errors: 0 },
    goal: { amount: 10000, currency: 'BRL', periodStart: '2027-01-01T12:00:00.000Z', periodEnd: '2027-01-31T12:00:00.000Z' },
    now: NOW,
  });
}

describe('relatório pós-conexão — caso-base sintético (frente 03, C1/C5/C6)', () => {
  it('dashboard: pipeline por moeda sem somar moedas, conversão e ciclo mediano', () => {
    const r = baseReport();
    expect(r.state).toBe('ready');
    expect(r.inventoryByKind).toEqual({ deal: 8, contact: 1 });
    const d = r.dashboard.data!;
    expect(d.openCount).toBe(4);
    expect(d.wonCount).toBe(2);
    expect(d.lostCount).toBe(2);
    expect(d.closedConversionRate).toBe(0.5);
    expect(d.medianSalesCycleDays).toBe(12);
    const brl = d.byCurrency.find((c) => c.currency === 'BRL')!;
    expect(brl.openValue).toBe(6000);
    expect(brl.wonValue).toBe(4000);
    expect(brl.averageWonTicket).toBe(2000);
    const usd = d.byCurrency.find((c) => c.currency === 'USD')!;
    expect(usd.openValue).toBe(1000);
    expect(usd.averageWonTicket).toBeNull(); // sem ganho em USD: null, não 0
    const semMoeda = d.byCurrency.find((c) => c.currency === 'sem-moeda')!;
    expect(semMoeda.openWithoutValue).toBe(1);
    expect(semMoeda.openValue).toBeNull();
  });

  it('forecast exclui e conta sem valor/probabilidade; cobertura de cálculo 50%', () => {
    const f = baseReport().forecast.data!;
    expect(f.calculationCoverageCount).toBe(0.5);
    const brl = f.byCurrency.find((c) => c.currency === 'BRL')!;
    expect(brl.weighted).toBe(1000); // 4000 × 0,25
    expect(brl.excludedWithoutProbability).toBe(1);
    const usd = f.byCurrency.find((c) => c.currency === 'USD')!;
    expect(usd.weighted).toBe(500); // probabilidade 50 lida como 50%
    expect(f.openWithoutExpectedClose).toBe(1);
    expect(f.byExpectedCloseMonth).toContainEqual(
      { month: '2027-01', currency: 'BRL', weighted: 1000, count: 1 },
    );
  });

  it('meta, cobertura e ritmo batem com o cálculo manual', () => {
    const g = baseReport().goal.data!;
    expect(g.wonInPeriod).toBe(4000);
    expect(g.attainmentRate).toBe(0.4);
    expect(g.remaining).toBe(6000);
    expect(g.pipelineCoverage).toBe(1); // (4000+2000) / 6000
    expect(g.expectedPaceRate).toBe(0.5); // 15 de 30 dias corridos
    expect(g.linearProjection).toBe(8000);
    expect(g.gapToGoal).toBe(2000);
    expect(g.dealsNeededAtAverageTicket).toBe(1);
  });

  it('alertas, funil, performance, origem e qualidade', () => {
    const r = baseReport();
    const alerts = Object.fromEntries(r.alerts.data!.map((a) => [a.id, a]));
    expect(alerts.sem_atividade.count).toBe(1);
    expect(alerts.sem_atividade.externalIds).toEqual(['o1']);
    expect(alerts.sem_proxima_atividade.count).toBe(3);
    expect(alerts.sem_responsavel.count).toBe(1);
    expect(alerts.sem_valor.count).toBe(1);
    expect(alerts.fechamento_vencido.count).toBe(0);

    const funnel = r.funnel.data!;
    expect(funnel.stages.map((s) => s.count)).toEqual([2, 2, 2, 2]);
    expect(funnel.stages[0].stockConversionToNext).toBe(1);
    expect(funnel.lossReasons).toEqual([{ reason: 'preco', count: 1, share: 0.5 }]);
    expect(funnel.lostWithoutReasonShare).toBe(0.5);

    const perf = Object.fromEntries(r.performance.data!.map((p) => [p.assigneeId, p]));
    expect(perf.u1.closedConversionRate).toBe(1);
    expect(perf['sem-responsavel'].openCount).toBe(1);

    const sources = Object.fromEntries(r.sources.data!.map((s) => [s.sourceId, s]));
    expect(sources['nao-informada'].createdCount).toBe(1);

    const quality = Object.fromEntries(r.quality.data!.completeness.map((c) => [c.field, c.rate]));
    expect(quality.valor).toBe(0.875);
    expect(quality.origem).toBe(0.875);
  });
});

describe('ausência não vira zero (C2/C3/C4)', () => {
  it('nunca sincronizou ≠ vazio ≠ stale', () => {
    const notSynced = buildPostConnectionReport({ provider: 'x', records: [], now: NOW });
    expect(notSynced.state).toBe('not_synced');
    expect(notSynced.dashboard.state).toBe('empty');
    expect(notSynced.dashboard.reason).toContain('Nenhuma sincronização');

    const empty = buildPostConnectionReport({
      provider: 'x', records: [], now: NOW,
      sync: { lastSuccessfulSyncAt: '2027-01-16T11:50:00.000Z', syncIntervalMinutes: 60 },
    });
    expect(empty.state).toBe('empty');
    expect(empty.dashboard.reason).toContain('zero registros');

    const stale = buildPostConnectionReport({
      provider: 'x', records: RECORDS, stages: STAGES, now: NOW,
      sync: { lastSuccessfulSyncAt: '2027-01-16T08:00:00.000Z', syncIntervalMinutes: 60 },
    });
    expect(stale.state).toBe('stale');
    expect(stale.freshness.stale).toBe(true);
    expect(stale.dashboard.state).toBe('ok'); // stale não apaga o dado, só sinaliza
  });

  it('sem meta e sem probabilidade: seções indisponíveis com motivo, resto funciona', () => {
    const r = buildPostConnectionReport({
      provider: 'x', now: NOW, stages: STAGES,
      records: [deal({ externalId: 'a', stageId: 'novo', customFields: { valor: 100, moeda: 'BRL' } })],
      sync: { lastSuccessfulSyncAt: NOW, syncIntervalMinutes: 60 },
    });
    expect(r.goal.state).toBe('unavailable');
    expect(r.goal.reason).toContain('Meta não configurada');
    expect(r.forecast.state).toBe('unavailable');
    expect(r.dashboard.state).toBe('ok');
    expect(r.dashboard.data!.closedConversionRate).toBeNull(); // denominador zero
    const alerts = Object.fromEntries(r.alerts.data!.map((a) => [a.id, a]));
    expect(alerts.sem_atividade.evaluable).toBe(false);
    expect(alerts.sem_atividade.count).toBeNull(); // não avaliável ≠ zero alertas
  });

  it('probabilidade padrão da etapa mapeada entra no forecast; commit só com mapeamento', () => {
    const r = buildPostConnectionReport({
      provider: 'x', now: NOW, stages: STAGES, records: RECORDS,
      stageProbabilities: { novo: 0.1 },
      commitStageIds: ['proposta'],
      sync: { lastSuccessfulSyncAt: NOW, syncIntervalMinutes: 60 },
    });
    const brl = r.forecast.data!.byCurrency.find((c) => c.currency === 'BRL')!;
    expect(brl.weighted).toBe(1200); // 1000 + 2000×0,1
    expect(brl.committedWeighted).toBe(1000);
    expect(baseReport().forecast.data!.byCurrency[0].committedWeighted).toBeNull();
  });

  it('reusa outcome do relatório de mapeamento (#1511) e declara amostra', () => {
    const r = buildPostConnectionReport({
      provider: 'x', now: NOW, totalReported: 500,
      records: [deal({ externalId: 'a', stageId: 'etapa-x', stageLabel: 'Etapa X',
        customFields: { valor: 10, moeda: 'BRL' } })],
      mappingReport: { stages: [{ stageId: 'etapa-x', outcome: 'won' }] },
      sync: { lastSuccessfulSyncAt: NOW, syncIntervalMinutes: 60 },
    });
    expect(r.dashboard.data!.wonCount).toBe(1);
    expect(r.isSample).toBe(true);
    expect(r.notes.join(' ')).toContain('amostra');
    expect(r.notes.join(' ')).not.toContain('inferidos do nome');
  });

  it('meta atingida: cobertura não se aplica (null), sem divisão inventada', () => {
    const r = buildPostConnectionReport({
      provider: 'x', now: NOW, stages: STAGES, records: RECORDS,
      goal: { amount: 3000, currency: 'BRL', periodStart: '2027-01-01T12:00:00.000Z', periodEnd: '2027-01-31T12:00:00.000Z' },
      sync: { lastSuccessfulSyncAt: NOW, syncIntervalMinutes: 60 },
    });
    expect(r.goal.data!.goalReached).toBe(true);
    expect(r.goal.data!.pipelineCoverage).toBeNull();
  });
});
