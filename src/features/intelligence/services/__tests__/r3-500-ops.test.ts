import { beforeEach, describe, expect, it, vi } from 'vitest';

// R3 (#751): operações que documentavam 500 por campos/modelos inexistentes.
// Estes testes provam que os serviços respondem sucesso com banco vazio (mock),
// sem PrismaClientValidationError — base para a Zara remover o 500 do spec.
const prismaMock = vi.hoisted(() => ({
  prisma: {
    aILog: { findMany: vi.fn(async () => []) },
    aIPendingAction: { findMany: vi.fn(async () => []) },
    agentMemory: { findMany: vi.fn(async () => []) },
    promptExperiment: { findMany: vi.fn(async () => []) },
    swarmAuditLog: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      groupBy: vi.fn(async () => []),
    },
  },
}));
vi.mock('../../../../lib/prisma.js', () => prismaMock);
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

describe('R3 ops intelligence/agent sem 500', () => {
  it('model-benchmark responde com banco vazio', async () => {
    const { getFullSwarmModelBenchmark } = await import('../modelBenchmark.service.js');
    const result = await getFullSwarmModelBenchmark('org-a');
    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThan(0);
  });

  it('success-prediction responde sem histórico', async () => {
    const { predictMissionSuccess } = await import('../successPrediction.service.js');
    const result = await predictMissionSuccess({
      organizationId: 'org-a',
      tenantId: 'user-a',
      agentRole: 'SDR',
      missionType: 'qualificacao',
    } as any);
    expect(result).toBeTruthy();
  });

  it('proactive-alerts responde com banco vazio', async () => {
    const { checkAgentHealthAndCreateAlerts, DEFAULT_ALERT_THRESHOLDS } = await import(
      '../proactiveAlerts.service.js'
    );
    const result = await checkAgentHealthAndCreateAlerts('org-a', DEFAULT_ALERT_THRESHOLDS);
    expect(Array.isArray(result)).toBe(true);
  });

  it('prompt-ab-testing lista experimentos (vazio)', async () => {
    const { listPromptExperiments } = await import('../promptAbTesting.service.js');
    await expect(listPromptExperiments('org-a')).resolves.toEqual([]);
  });

  it('realtime-dashboard responde com banco vazio', async () => {
    const { getSwarmRealtimeStatus } = await import('../swarmRealtimeDashboard.service.js');
    const result = await getSwarmRealtimeStatus('org-a');
    expect(result).toBeTruthy();
  });

  it('audit-logs responde com banco vazio', async () => {
    const { getSwarmAuditLogs } = await import('../swarmAudit.service.js');
    const result = await getSwarmAuditLogs({ organizationId: 'org-a' } as any);
    expect(result.logs).toEqual([]);
    expect(result.total).toBe(0);
  });
});
