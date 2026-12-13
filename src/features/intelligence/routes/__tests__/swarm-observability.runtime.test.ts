import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../config/env.js', () => ({
  env: { SWARM_SCHEDULER_ENABLED: false, SWARM_MISSION_QUEUE_TIMEOUT_MS: 60000 },
}));
vi.mock('../../../../lib/prisma.js', () => ({ prisma: {} }));

const { swarmObservabilityRoutes } = await import('../swarm-observability.routes.js');
const { acquireMissionSlot, releaseMissionSlot } = await import(
  '../../services/swarmConcurrency.service.js'
);

function buildApp() {
  const app = express();
  app.use((req, _res, next) => {
    (req as unknown as { user: { organizationId: string } }).user = {
      organizationId: 'org-status',
    };
    next();
  });
  app.use('/observability', swarmObservabilityRoutes);
  return app;
}

describe('GET /observability/runtime', () => {
  it('reporta kill switch, scheduler e ocupação da própria organização', async () => {
    const previous = process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS;
    process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS = 'org-status';
    await acquireMissionSlot('org-status', 'sess-status');
    try {
      const res = await request(buildApp()).get('/observability/runtime');
      expect(res.status).toBe(200);
      expect(res.body.data.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(res.body.data.runtimeDisabled).toBe(true);
      expect(res.body.data.runtimeState).toBe('disabled');
      expect(res.body.data.acceptingMissions).toBe(false);
      expect(res.body.data.acceptingState).toBe('refusing');
      expect(res.body.data.refusalReason).toBe('runtime_disabled');
      expect(res.body.data.health).toBe('disabled');
      expect(res.body.data.summary).toContain('desligado');
      expect(res.body.data.severity).toBe('critical');
      expect(res.body.data.recommendedAction).toContain('kill switch');
      expect(res.body.data.needsAttention).toBe(true);
      expect(res.body.data.attentionReason).toBe('runtime_disabled');
      expect(res.body.data.canRetryLater).toBe(false);
      expect(res.body.data.retryHint).toContain('kill switch');
      expect(res.body.data.operatorNote).toContain('single-instance');
      expect(res.body.data.dataScope).toBe('organization');
      expect(res.body.data.source).toBe('runtime-state');
      expect(res.body.data.contractVersion).toBe(1);
      expect(res.body.data.generatedBy).toBe('swarm-observability');
      expect(res.body.data.locale).toBe('pt-BR');
      expect(res.body.data.timezone).toBe('America/Sao_Paulo');
      expect(res.body.data.currency).toBe('BRL');
      expect(res.body.data.dataMode).toBe('organization-state');
      expect(res.body.data.schedulerEnabled).toBe(false);
      expect(res.body.data.schedulerState).toBe('disabled');
      expect(res.body.data.concurrency).toMatchObject({
        active: 1,
        waiting: 0,
        totalInSystem: 1,
        idle: false,
        hasQueue: false,
        atCapacity: expect.any(Boolean),
        nearCapacity: expect.any(Boolean),
        headroomPercent: expect.any(Number),
        loadLevel: expect.any(String),
        available: expect.any(Number),
        saturated: expect.any(Boolean),
        utilizationPercent: expect.any(Number),
        queuePressurePercent: 0,
        queueTimeoutMs: 60000,
        queueTimeoutSeconds: 60,
        scope: 'single-instance',
      });
    } finally {
      releaseMissionSlot('org-status', 'sess-status');
      if (previous === undefined) delete process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS;
      else process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS = previous;
    }
  });
});
