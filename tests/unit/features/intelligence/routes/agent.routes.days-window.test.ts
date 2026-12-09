import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * Schemathesis #567: `days` sem validação → Invalid Date / Postgres 22009 (500) com valor gigante.
 * Agora inteiro 1–365 (default 30); fora disso 400 sem chegar ao serviço.
 */
const analyzeAgentCostsMock = vi.fn();
const generateAgentUsageHeatmapMock = vi.fn();
vi.mock('../../../../../src/features/intelligence/services/agentCostAnalysis.service.js', () => ({
  analyzeAgentCosts: (...a: unknown[]) => analyzeAgentCostsMock(...a),
}));
vi.mock('../../../../../src/features/intelligence/services/agentUsageHeatmap.service.js', () => ({
  generateAgentUsageHeatmap: (...a: unknown[]) => generateAgentUsageHeatmapMock(...a),
}));
vi.mock('../../../../../src/features/intelligence/agents/learning.agent.js', () => ({
  LearningAgent: vi.fn(),
  getLearningProfileHistory: vi.fn(),
  rollbackLearningProfile: vi.fn(),
  approveLearningProfileVersion: vi.fn(),
  rejectLearningProfileVersion: vi.fn(),
}));
vi.mock('../../../../../src/features/intelligence/services/evaluationMetrics.service.js', () => ({
  getEvaluationMetricsSnapshot: vi.fn(),
}));
vi.mock('../../../../../src/features/intelligence/services/swarmScheduler.service.js', () => ({
  getSwarmSloSnapshot: vi.fn(),
}));
vi.mock('../../../../../src/lib/ai/gateway.js', () => ({
  getAiModel: vi.fn(),
  logAiUsage: vi.fn(),
}));
vi.mock('../../../../../src/features/intelligence/services/guardrails.service.js', () => ({
  redactAndTrackPiiLeak: vi.fn(async (text: string) => text),
}));
vi.mock('../../../../../src/features/intelligence/services/voicebox.service.js', () => ({
  synthesizeSpeech: vi.fn(),
}));
vi.mock('../../../../../src/features/intelligence/agents/supervisor.agent.js', () => ({
  SwarmOrchestrator: vi.fn(),
}));

import { agentRoutes } from '@/features/intelligence/routes/agent.routes';
import { errorHandler } from '@/shared/middlewares/errorHandler';

function buildApp(user = { id: 'user-1', organizationId: 'org-1', role: 'GESTOR' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: typeof user }).user = user;
    next();
  });
  app.use('/api/agent', agentRoutes);
  app.use(errorHandler);
  return app;
}


beforeEach(() => {
  vi.clearAllMocks();
  analyzeAgentCostsMock.mockResolvedValue({ agents: [] });
  generateAgentUsageHeatmapMock.mockResolvedValue({ agents: [] });
});

describe.each([
  ['/api/agent/cost-analysis', analyzeAgentCostsMock],
  ['/api/agent/usage-heatmap', generateAgentUsageHeatmapMock],
])('GET %s — janela `days`', (url, serviceMock) => {
  it('sem days usa 30', async () => {
    const res = await request(buildApp()).get(url);
    expect(res.status).toBe(200);
    expect(serviceMock).toHaveBeenCalledWith('org-1', 30);
  });

  it('days válido (1 e 365) é repassado como inteiro', async () => {
    expect((await request(buildApp()).get(`${url}?days=1`)).status).toBe(200);
    expect(serviceMock).toHaveBeenLastCalledWith('org-1', 1);
    expect((await request(buildApp()).get(`${url}?days=365`)).status).toBe(200);
    expect(serviceMock).toHaveBeenLastCalledWith('org-1', 365);
  });

  it.each(['0', '-5', '366', '99999999999999999999', '1e9', 'abc', '1.5'])(
    'days=%s hostil devolve 400 sem chamar o serviço',
    async (days) => {
      const res = await request(buildApp()).get(`${url}?days=${days}`);
      expect(res.status).toBe(400);
      expect(serviceMock).not.toHaveBeenCalled();
    },
  );
});
