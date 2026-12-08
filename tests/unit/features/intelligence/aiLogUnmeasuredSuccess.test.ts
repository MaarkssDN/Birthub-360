/**
 * §25 (nenhuma métrica fabricada): o AILog só registra chamadas concluídas — não há coluna de
 * sucesso/erro. Sucesso/erro são `null` (não medido), nunca 100%/0% derivados de `logs.length`, e
 * nenhum alerta de errorRate dispara com dado fabricado.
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

const LOGS = Array.from({ length: 20 }, () => ({ latencyMs: 100, cost: 0.01, tokens: 50 }));

beforeEach(() => {
  aiLogFindMany.mockReset().mockResolvedValue(LOGS);
  pendingFindMany.mockReset().mockResolvedValue([]);
});

describe('modelBenchmark — sucesso não medido', () => {
  it('successRate/successful/failed são null; custo e latência continuam medidos', async () => {
    const m = await calculateModelMetrics('org-1', 'gpt-4o', 'SDR', 60);
    expect(m.totalExecutions).toBe(20);
    expect(m.successRate).toBeNull();
    expect(m.successfulExecutions).toBeNull();
    expect(m.failedExecutions).toBeNull();
    expect(m.avgLatencyMs).toBe(100);
    expect(m.totalCostUsd).toBeCloseTo(0.2);
  });

  it('comparação não elege "melhor taxa de sucesso" nem a menciona como fato', async () => {
    const c = await compareModelsForAgent('org-1', 'SDR', ['gpt-4o'], 60);
    expect(c.bestBySuccessRate).toBeNull();
    expect(c.recommendation).toMatch(/não medida/);
  });
});

describe('proactiveAlerts — errorRate não medido', () => {
  it('errorRate null e nenhum alerta de errorRate, mesmo com limiar 0', async () => {
    const m = await calculateAgentHealthMetrics('org-1', 'SDR', 60);
    expect(m.errorRate).toBeNull();
    expect(m.failedExecutions).toBeNull();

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
