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
      expect(res.body.data.audience).toBe('authenticated-organization');
      expect(res.body.data.visibility).toBe('organization-only');
      expect(res.body.data.access).toBe('read-only');
      expect(res.body.data.cache).toBe('no-store');
      expect(res.body.data.freshness).toBe('live');
      expect(res.body.data.readOrigin).toBe('in-memory');
      expect(res.body.data.instanceScope).toBe('single');
      expect(res.body.data.coordination).toBe('local-only');
      expect(res.body.data.distributed).toBe(false);
      expect(['waiting', 'empty']).toContain(res.body.data.queueState);
      expect(['running', 'idle']).toContain(res.body.data.activeState);
      expect(['full', 'available']).toContain(res.body.data.capacityState);
      expect(['opt-in-enabled', 'opt-in-disabled']).toContain(res.body.data.schedulerMode);
      expect(['engaged', 'disengaged']).toContain(res.body.data.killSwitchState);
      expect(res.body.data.auditMode).toBe('strict');
      expect(res.body.data.tenantMode).toBe('fail-closed');
      expect(res.body.data.piiMode).toBe('fail-closed');
      expect(res.body.data.queueMode).toBe('local-single-instance');
      expect(res.body.data.metricsMode).toBe('prometheus-no-org-label');
      expect(res.body.data.alertMode).toBe('prometheus-rules');
      expect(res.body.data.runbookMode).toBe('documented');
      expect(res.body.data.contractMode).toBe('openapi');
      expect(res.body.data.idempotencyMode).toBe('session-slot');
      expect(res.body.data.concurrencyMode).toBe('per-organization-local');
      expect(res.body.data.checkpointMode).toBe('postgres-tenant-thread');
      expect(res.body.data.supervisorMode).toBe('langgraph');
      expect(res.body.data.fallbackMode).toBe('groq-openai-ollama');
      expect(res.body.data.streamMode).toBe('sse');
      expect(res.body.data.missionMode).toBe('sync-and-stream');
      expect(res.body.data.specialistMode).toBe('commercial-v3');
      expect(res.body.data.consentMode).toBe('pii-gate');
      expect(res.body.data.timeoutMode).toBe('queue-only');
      expect(res.body.data.retryMode).toBe('client-side');
      expect(res.body.data.backpressureMode).toBe('queue-timeout');
      expect(res.body.data.admissionMode).toBe('slot-gated');
      expect(res.body.data.isolationMode).toBe('tenant-slot');
      expect(res.body.data.refusalMode).toBe('typed-errors');
      expect(res.body.data.releaseMode).toBe('slot-release');
      expect(res.body.data.logMode).toBe('structured-no-org');
      expect(res.body.data.traceMode).toBe('otel-sdk');
      expect(res.body.data.errorMode).toBe('typed-4xx-5xx');
      expect(res.body.data.shutdownMode).toBe('graceful-slot-release');
      expect(res.body.data.startupMode).toBe('opt-in-scheduler');
      expect(res.body.data.configMode).toBe('env-validated');
      expect(res.body.data.secretMode).toBe('vault-byok');
      expect(res.body.data.authMode).toBe('session-tenant');
      expect(res.body.data.costMode).toBe('byok-zero');
      expect(res.body.data.deployMode).toBe('production-no-go');
      expect(res.body.data.privacyMode).toBe('lgpd-minimal');
      expect(res.body.data.retentionMode).toBe('policy-based');
      expect(res.body.data.exportMode).toBe('async-signed');
      expect(res.body.data.webhookMode).toBe('hmac-signed');
      expect(res.body.data.syncMode).toBe('bidirectional-guarded');
      expect(res.body.data.backupMode).toBe('checkpoint-postgres');
      expect(res.body.data.restoreMode).toBe('checkpoint-verified');
      expect(res.body.data.migrationMode).toBe('prisma-versioned');
      expect(res.body.data.seedMode).toBe('layered-synthetic');
      expect(res.body.data.searchMode).toBe('tenant-scoped');
      expect(res.body.data.notificationMode).toBe('quiet-hours-p0');
      expect(res.body.data.importMode).toBe('async-validated');
      expect(res.body.data.dedupMode).toBe('merge-guarded');
      expect(res.body.data.enrichmentMode).toBe('approval-gated');
      expect(res.body.data.scoringMode).toBe('explainable-local');
      expect(res.body.data.forecastMode).toBe('quota-aware');
      expect(res.body.data.routingMode).toBe('round-robin-guarded');
      expect(res.body.data.playbookMode).toBe('versioned-steps');
      expect(res.body.data.templateMode).toBe('sanitized-pii');
      expect(res.body.data.campaignMode).toBe('opt-in-consent');
      expect(res.body.data.journeyMode).toBe('trigger-guarded');
      expect(res.body.data.segmentMode).toBe('dynamic-tenant');
      expect(res.body.data.audienceMode).toBe('consent-filtered');
      expect(res.body.data.attributionMode).toBe('first-touch');
      expect(res.body.data.funnelMode).toBe('stage-ordered');
      expect(res.body.data.cohortMode).toBe('time-bucketed');
      expect(res.body.data.experimentMode).toBe('flag-gated');
      expect(res.body.data.variantMode).toBe('deterministic-hash');
      expect(res.body.data.rolloutMode).toBe('gradual-percent');
      expect(res.body.data.gateMode).toBe('independent-audit');
      expect(res.body.data.approvalMode).toBe('human-final');
      expect(res.body.data.evidenceMode).toBe('sha-pinned');
      expect(res.body.data.handoffMode).toBe('explicit-receipt');
      expect(res.body.data.dispatchMode).toBe('coordinated-queue');
      expect(res.body.data.lockMode).toBe('per-front');
      expect(res.body.data.cloneMode).toBe('isolated-tree');
      expect(res.body.data.branchMode).toBe('per-lot');
      expect(res.body.data.commitMode).toBe('local-only');
      expect(res.body.data.reviewMode).toBe('draft-first');
      expect(res.body.data.ciMode).toBe('exact-head-green');
      expect(res.body.data.mergeMode).toBe('rule-007-gated');
      expect(res.body.data.versionMode).toBe('semver-tagged');
      expect(res.body.data.changelogMode).toBe('per-release');
      expect(res.body.data.docsMode).toBe('openapi-synced');
      expect(res.body.data.supportMode).toBe('runbook-guided');
      expect(res.body.data.onboardingMode).toBe('guided-checklist');
      expect(res.body.data.trainingMode).toBe('role-based');
      expect(res.body.data.slaMode).toBe('tiered-response');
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
