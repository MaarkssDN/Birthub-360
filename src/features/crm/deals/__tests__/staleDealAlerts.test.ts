import { describe, expect, it } from 'vitest';
import {
  evaluateStaleDeals,
  type StaleDealInput,
  summarizeStaleDealAlerts,
} from '../staleDealAlerts.js';

const NOW = new Date('2027-01-02T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

function deal(overrides: Partial<StaleDealInput> = {}): StaleDealInput {
  return {
    id: 'deal-1',
    tenantId: 'tenant-1',
    stageId: 'proposal',
    status: 'open',
    lastInteractionAt: daysAgo(10),
    valueCents: 100_000,
    ownerId: 'user-1',
    ...overrides,
  };
}

describe('[42 · Lívia] N20 alertas de negócio parado', () => {
  it('alerta deal aberto sem interação além do limiar padrão (7d)', () => {
    const { alerts } = evaluateStaleDeals([deal()], {}, NOW);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      dealId: 'deal-1',
      daysWithoutInteraction: 10,
      thresholdDays: 7,
      severity: 'warning',
      basis: 'lastInteraction',
      dedupKey: 'stale-deal:tenant-1:deal-1:proposal:warning',
    });
  });

  it('não alerta antes do limiar nem deal ganho/perdido', () => {
    const { alerts } = evaluateStaleDeals(
      [
        deal({ id: 'a', lastInteractionAt: daysAgo(6) }),
        deal({ id: 'b', status: 'won', lastInteractionAt: daysAgo(90) }),
        deal({ id: 'c', status: 'lost', lastInteractionAt: daysAgo(90) }),
      ],
      {},
      NOW,
    );
    expect(alerts).toHaveLength(0);
  });

  it('limiar por etapa vence o padrão e escala para critical em 2×', () => {
    const config = { defaultThresholdDays: 7, thresholdDaysByStage: { proposal: 3 } };
    const { alerts } = evaluateStaleDeals(
      [deal({ id: 'a', lastInteractionAt: daysAgo(3) }), deal({ id: 'b', lastInteractionAt: daysAgo(6) })],
      config,
      NOW,
    );
    expect(alerts.map((a) => [a.dealId, a.severity])).toEqual([
      ['b', 'critical'],
      ['a', 'warning'],
    ]);
  });

  it('sem interação registrada usa entrada na etapa como base declarada', () => {
    const { alerts } = evaluateStaleDeals(
      [deal({ lastInteractionAt: null, stageEnteredAt: daysAgo(20) })],
      {},
      NOW,
    );
    expect(alerts[0]).toMatchObject({ basis: 'stageEntered', severity: 'critical' });
  });

  it('sem nenhuma data não inventa alerta: conta skippedNoBasis', () => {
    const result = evaluateStaleDeals([deal({ lastInteractionAt: null })], {}, NOW);
    expect(result.alerts).toHaveLength(0);
    expect(result.skippedNoBasis).toBe(1);
  });

  it('data futura ou tenant vazio conta skippedInvalid, sem alerta', () => {
    const result = evaluateStaleDeals(
      [
        deal({ id: 'a', lastInteractionAt: daysAgo(-2) }),
        deal({ id: 'b', tenantId: '  ' }),
      ],
      {},
      NOW,
    );
    expect(result.alerts).toHaveLength(0);
    expect(result.skippedInvalid).toBe(2);
  });

  it('deal duplicado na entrada gera um alerta só, o mais severo', () => {
    const { alerts } = evaluateStaleDeals(
      [deal({ lastInteractionAt: daysAgo(8) }), deal({ lastInteractionAt: daysAgo(30) })],
      {},
      NOW,
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('critical');
    expect(alerts[0].daysWithoutInteraction).toBe(30);
  });

  it('mesmo dealId em tenants diferentes não funde (isolamento)', () => {
    const { alerts } = evaluateStaleDeals(
      [deal(), deal({ tenantId: 'tenant-2' })],
      {},
      NOW,
    );
    expect(alerts).toHaveLength(2);
    expect(new Set(alerts.map((a) => a.dedupKey)).size).toBe(2);
  });

  it('configuração inválida falha alto, não vira limiar silencioso', () => {
    expect(() => evaluateStaleDeals([], { defaultThresholdDays: 0 }, NOW)).toThrow(/entre 1 e 365/);
    expect(() => evaluateStaleDeals([], { thresholdDaysByStage: { proposal: -1 } }, NOW)).toThrow(
      /proposal/,
    );
    expect(() => evaluateStaleDeals([], { criticalMultiplier: 1 }, NOW)).toThrow(/maior que 1/);
  });

  it('resumo agrupa por etapa e dono sem perder valor nem críticos', () => {
    const { alerts } = evaluateStaleDeals(
      [
        deal({ id: 'a', lastInteractionAt: daysAgo(30), valueCents: 50_000 }),
        deal({ id: 'b', stageId: 'negotiation', ownerId: null, valueCents: 70_000 }),
      ],
      {},
      NOW,
    );
    const summary = summarizeStaleDealAlerts(alerts);
    expect(summary).toMatchObject({ total: 2, critical: 1, warning: 1, totalValueCents: 120_000 });
    expect(summary.byStage).toHaveLength(2);
    expect(summary.byOwner.map((o) => o.ownerId).sort()).toEqual([null, 'user-1']);
  });
});
