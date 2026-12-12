/**
 * Item 17 (Mapa): AILog.status registra sucesso/erro — métricas são contadas de verdade,
 * nunca fabricadas. Sem execuções na janela, taxa segue null e nenhum alerta dispara (§25).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const aiLogFindMany = vi.fn();
const pendingFindMany = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    aILog: { findMany: (...a: unknown[]) => aiLogFindMany(...a) },
    aIPendingAction: { findMany: (...a: unknown[]) => pendingFindMany(...a) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  calculateModelMetrics,
  compareModelsForAgent,
} from '../../../../src/features/intelligence/services/modelBenchmark.service.js';
import {
  calculateAgentHealthMetrics,
  checkAgentHealthAndCreateAlerts,
} from '../../../../src/features/intelligence/services/proactiveAlerts.service.js';
import { predictMissionSuccess } from '../../../../src/features/intelligence/services/successPrediction.service.js';

// 15 sucessos + 5 erros registrados.
const LOGS = [
  ...Array.from({ length: 15 }, () => ({ latencyMs: 100, cost: 0.01, tokens: 50, status: 'success' })),
  ...Array.from({ length: 5 }, () => ({ latencyMs: 100, cost: 0.01, tokens: 50, status: 'error' })),
];

beforeEach(() => {
  aiLogFindMany.mockReset().mockResolvedValue(LOGS);
  pendingFindMany.mockReset().mockResolvedValue([]);
});

describe('modelBenchmark — sucesso medido de AILog.status', () => {
  it('conta sucesso/erro reais; custo e latência continuam medidos', async () => {
    const m = await calculateModelMetrics('org-1', 'gpt-4o', 'SDR', 60);
    expect(m.totalExecutions).toBe(20);
    expect(m.successfulExecutions).toBe(15);
    expect(m.failedExecutions).toBe(5);
    expect(m.successRate).toBeCloseTo(0.75);
    expect(m.avgLatencyMs).toBe(100);
    expect(m.totalCostUsd).toBeCloseTo(0.2);
  });

  it('sem execuções: successRate null, nunca 0%/100% fabricado', async () => {
    aiLogFindMany.mockResolvedValue([]);
    const m = await calculateModelMetrics('org-1', 'gpt-4o', 'SDR', 60);
    expect(m.successRate).toBeNull();
    expect(m.successfulExecutions).toBe(0);
    expect(m.failedExecutions).toBe(0);
  });

  it('comparação elege melhor taxa de sucesso medida', async () => {
    const c = await compareModelsForAgent('org-1', 'SDR', ['gpt-4o'], 60);
    expect(c.bestBySuccessRate?.modelName).toBe('gpt-4o');
    expect(c.recommendation).not.toMatch(/não medida/);
  });
});

describe('proactiveAlerts — errorRate medido', () => {
  it('errorRate real dispara alerta acima do limiar', async () => {
    const m = await calculateAgentHealthMetrics('org-1', 'SDR', 60);
    expect(m.errorRate).toBeCloseTo(0.25);
    expect(m.failedExecutions).toBe(5);
    expect(m.successfulExecutions).toBe(15);

    const alerts = await checkAgentHealthAndCreateAlerts('org-1', [
      { metric: 'errorRate', threshold: 0.05, comparison: 'gt', windowMinutes: 60 },
    ]);
    expect(alerts.length).toBeGreaterThan(0);
  });

  it('sem execuções: errorRate null e nenhum alerta, mesmo com limiar 0', async () => {
    aiLogFindMany.mockResolvedValue([]);
    const m = await calculateAgentHealthMetrics('org-1', 'SDR', 60);
    expect(m.errorRate).toBeNull();

    const alerts = await checkAgentHealthAndCreateAlerts('org-1', [
      { metric: 'errorRate', threshold: 0, comparison: 'gt', windowMinutes: 60 },
    ]);
    expect(alerts).toEqual([]);
  });
});

describe('successPrediction — sem histórico de sucesso fabricado', () => {
  it('não cria fator "agent_history" por taxa de sucesso', async () => {
    const p = await predictMissionSuccess({
      organizationId: 'org-1',
      tenantId: 'org-1',
      agentRole: 'SDR',
      missionType: 'outreach',
    });
    expect(p.factors.find((f) => f.factor === 'agent_history')).toBeUndefined();
    expect(p.conversionProbability).toBeGreaterThanOrEqual(0);
    expect(p.conversionProbability).toBeLessThanOrEqual(1);
  });
});
