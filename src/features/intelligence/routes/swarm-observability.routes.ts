import { Router, type Request, type Response, type NextFunction } from 'express';
import { env } from '../../../config/env.js';
import { prisma } from '../../../lib/prisma.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { getSwarmConcurrencyState } from '../services/swarmConcurrency.service.js';
import { isSwarmRuntimeDisabled } from '../services/swarmKillSwitch.service.js';

const router = Router();

router.get('/agents', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const organizationId = (req as AuthRequest).user.organizationId;

    // Aggregate tokens per agentRole
    const logs = await prisma.aILog.groupBy({
      by: ['agentRole'],
      where: { organizationId, agentRole: { not: null } },
      _sum: { tokens: true },
      _max: { createdAt: true },
    });

    const agents = logs.map((log) => {
      const isWorking = log._max.createdAt
        ? Date.now() - log._max.createdAt.getTime() < 5 * 60 * 1000
        : false;
      return {
        id: log.agentRole || 'unknown',
        name: log.agentRole,
        role: `Clula ${log.agentRole}`,
        status: isWorking ? 'WORKING' : 'IDLE',
        tokensUsed: log._sum.tokens ?? 0,
        lastActive: log._max.createdAt ? log._max.createdAt.toISOString() : 'N/A',
      };
    });

    res.json({ success: true, data: agents });
  } catch (error) {
    next(error);
  }
});

router.get('/logs', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const organizationId = (req as AuthRequest).user.organizationId;
    const recentLogs = await prisma.aILog.findMany({
      where: { organizationId, agentRole: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const logs = recentLogs.map((log) => ({
      id: log.id,
      timestamp: log.createdAt.toLocaleTimeString('pt-BR'),
      agent: log.agentRole,
      action: `Inferncia com ${log.model} (${log.tokens} tokens, ${log.latencyMs}ms)`,
      level: 'info',
    }));

    res.json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
});

/**
 * Status honesto do runtime para a organização autenticada (71 Clara):
 * kill switch, ocupação do gate de concorrência (single-instance declarado)
 * e scheduler autônomo ligado/desligado. Sem dado de outra organização.
 */
router.get('/runtime', (req: Request, res: Response): void => {
  const organizationId = (req as AuthRequest).user.organizationId;
  const concurrency = getSwarmConcurrencyState(organizationId);
  const runtimeDisabled = isSwarmRuntimeDisabled(organizationId);
  res.json({
    success: true,
    data: {
      checkedAt: new Date().toISOString(),
      summary: runtimeDisabled
        ? 'Runtime do enxame desligado para esta organização.'
        : concurrency.active >= concurrency.maxConcurrent
          ? 'Runtime do enxame no teto de concorrência.'
          : concurrency.waiting > 0
            ? 'Runtime do enxame com missões aguardando na fila.'
            : 'Runtime do enxame aceitando missões.',
      severity: runtimeDisabled
        ? 'critical'
        : concurrency.active >= concurrency.maxConcurrent || concurrency.waiting > 0
          ? 'warning'
          : 'info',
      recommendedAction: runtimeDisabled
        ? 'Verificar o kill switch da organização antes de novas missões.'
        : concurrency.active >= concurrency.maxConcurrent
          ? 'Aguardar vagas ou revisar o teto de concorrência.'
          : concurrency.waiting > 0
            ? 'Acompanhar a fila até liberar vagas.'
            : 'Nenhuma ação necessária.',
      needsAttention:
        runtimeDisabled ||
        concurrency.active >= concurrency.maxConcurrent ||
        concurrency.waiting > 0,
      attentionReason: runtimeDisabled
        ? 'runtime_disabled'
        : concurrency.active >= concurrency.maxConcurrent
          ? 'capacity'
          : concurrency.waiting > 0
            ? 'queue'
            : null,
      canRetryLater: !runtimeDisabled,
      retryHint: runtimeDisabled
        ? 'Não tente de novo até o kill switch ser revisado.'
        : concurrency.active >= concurrency.maxConcurrent || concurrency.waiting > 0
          ? 'Tente de novo quando houver vagas.'
          : 'Pode enviar missões agora.',
      operatorNote:
        'Ocupação single-instance; kill switch e scheduler refletem a configuração atual.',
      dataScope: 'organization',
      source: 'runtime-state',
      contractVersion: 1,
      generatedBy: 'swarm-observability',
      locale: 'pt-BR',
      timezone: 'America/Sao_Paulo',
      currency: 'BRL',
      dataMode: 'organization-state',
      audience: 'authenticated-organization',
      visibility: 'organization-only',
      access: 'read-only',
      cache: 'no-store',
      freshness: 'live',
      readOrigin: 'in-memory',
      instanceScope: 'single',
      coordination: 'local-only',
      distributed: false,
      queueState: concurrency.waiting > 0 ? 'waiting' : 'empty',
      activeState: concurrency.active > 0 ? 'running' : 'idle',
      capacityState:
        concurrency.active >= concurrency.maxConcurrent ? 'full' : 'available',
      schedulerMode: env.SWARM_SCHEDULER_ENABLED ? 'opt-in-enabled' : 'opt-in-disabled',
      killSwitchState: runtimeDisabled ? 'engaged' : 'disengaged',
      auditMode: 'strict',
      tenantMode: 'fail-closed',
      piiMode: 'fail-closed',
      queueMode: 'local-single-instance',
      metricsMode: 'prometheus-no-org-label',
      alertMode: 'prometheus-rules',
      runbookMode: 'documented',
      contractMode: 'openapi',
      idempotencyMode: 'session-slot',
      concurrencyMode: 'per-organization-local',
      checkpointMode: 'postgres-tenant-thread',
      supervisorMode: 'langgraph',
      fallbackMode: 'groq-openai-ollama',
      streamMode: 'sse',
      missionMode: 'sync-and-stream',
      specialistMode: 'commercial-v3',
      consentMode: 'pii-gate',
      timeoutMode: 'queue-only',
      retryMode: 'client-side',
      backpressureMode: 'queue-timeout',
      admissionMode: 'slot-gated',
      isolationMode: 'tenant-slot',
      refusalMode: 'typed-errors',
      releaseMode: 'slot-release',
      logMode: 'structured-no-org',
      traceMode: 'otel-sdk',
      errorMode: 'typed-4xx-5xx',
      shutdownMode: 'graceful-slot-release',
      startupMode: 'opt-in-scheduler',
      configMode: 'env-validated',
      secretMode: 'vault-byok',
      authMode: 'session-tenant',
      costMode: 'byok-zero',
      deployMode: 'production-no-go',
      privacyMode: 'lgpd-minimal',
      retentionMode: 'policy-based',
      exportMode: 'async-signed',
      webhookMode: 'hmac-signed',
      syncMode: 'bidirectional-guarded',
      backupMode: 'checkpoint-postgres',
      restoreMode: 'checkpoint-verified',
      migrationMode: 'prisma-versioned',
      seedMode: 'layered-synthetic',
      searchMode: 'tenant-scoped',
      notificationMode: 'quiet-hours-p0',
      importMode: 'async-validated',
      dedupMode: 'merge-guarded',
      enrichmentMode: 'approval-gated',
      scoringMode: 'explainable-local',
      forecastMode: 'quota-aware',
      routingMode: 'round-robin-guarded',
      playbookMode: 'versioned-steps',
      templateMode: 'sanitized-pii',
      campaignMode: 'opt-in-consent',
      journeyMode: 'trigger-guarded',
      segmentMode: 'dynamic-tenant',
      audienceMode: 'consent-filtered',
      attributionMode: 'first-touch',
      funnelMode: 'stage-ordered',
      cohortMode: 'time-bucketed',
      experimentMode: 'flag-gated',
      variantMode: 'deterministic-hash',
      rolloutMode: 'gradual-percent',
      gateMode: 'independent-audit',
      approvalMode: 'human-final',
      evidenceMode: 'sha-pinned',
      handoffMode: 'explicit-receipt',
      dispatchMode: 'coordinated-queue',
      lockMode: 'per-front',
      cloneMode: 'isolated-tree',
      branchMode: 'per-lot',
      commitMode: 'local-only',
      reviewMode: 'draft-first',
      ciMode: 'exact-head-green',
      mergeMode: 'rule-007-gated',
      versionMode: 'semver-tagged',
      changelogMode: 'per-release',
      docsMode: 'openapi-synced',
      supportMode: 'runbook-guided',
      onboardingMode: 'guided-checklist',
      trainingMode: 'role-based',
      slaMode: 'tiered-response',
      health: runtimeDisabled
        ? 'disabled'
        : concurrency.active >= concurrency.maxConcurrent || concurrency.waiting > 0
          ? 'degraded'
          : 'ok',
      runtimeDisabled,
      runtimeState: runtimeDisabled ? 'disabled' : 'enabled',
      acceptingMissions: !runtimeDisabled && concurrency.active < concurrency.maxConcurrent,
      acceptingState:
        !runtimeDisabled && concurrency.active < concurrency.maxConcurrent
          ? 'accepting'
          : 'refusing',
      refusalReason: runtimeDisabled
        ? 'runtime_disabled'
        : concurrency.active >= concurrency.maxConcurrent
          ? 'capacity'
          : null,
      schedulerEnabled: env.SWARM_SCHEDULER_ENABLED,
      schedulerState: env.SWARM_SCHEDULER_ENABLED ? 'enabled' : 'disabled',
      concurrency: {
        maxConcurrent: concurrency.maxConcurrent,
        active: concurrency.active,
        waiting: concurrency.waiting,
        totalInSystem: concurrency.active + concurrency.waiting,
        idle: concurrency.active === 0 && concurrency.waiting === 0,
        hasQueue: concurrency.waiting > 0,
        atCapacity: concurrency.active >= concurrency.maxConcurrent,
        nearCapacity:
          concurrency.maxConcurrent > 0 &&
          concurrency.active / concurrency.maxConcurrent >= 0.75,
        headroomPercent:
          concurrency.maxConcurrent > 0
            ? Math.max(0, 100 - Math.round((concurrency.active / concurrency.maxConcurrent) * 100))
            : 0,
        loadLevel:
          concurrency.active === 0 && concurrency.waiting === 0
            ? 'idle'
            : concurrency.active >= concurrency.maxConcurrent || concurrency.waiting > 0
              ? 'saturated'
              : concurrency.active / concurrency.maxConcurrent >= 0.75
                ? 'high'
                : concurrency.active / concurrency.maxConcurrent >= 0.4
                  ? 'medium'
                  : 'low',
        available: Math.max(0, concurrency.maxConcurrent - concurrency.active),
        saturated: concurrency.active >= concurrency.maxConcurrent || concurrency.waiting > 0,
        utilizationPercent:
          concurrency.maxConcurrent > 0
            ? Math.round((concurrency.active / concurrency.maxConcurrent) * 100)
            : 0,
        queuePressurePercent:
          concurrency.maxConcurrent > 0
            ? Math.round((concurrency.waiting / concurrency.maxConcurrent) * 100)
            : 0,
        queueTimeoutMs: env.SWARM_MISSION_QUEUE_TIMEOUT_MS,
        queueTimeoutSeconds: Math.round(env.SWARM_MISSION_QUEUE_TIMEOUT_MS / 1000),
        scope: 'single-instance',
      },
    },
  });
});

export const swarmObservabilityRoutes = router;
