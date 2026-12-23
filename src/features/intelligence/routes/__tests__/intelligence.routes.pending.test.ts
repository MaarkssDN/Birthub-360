/**
 * Cobre os handlers IA-07 de `intelligence.routes.ts`: GET /pending/failed e
 * POST /pending/:id/retry (RBAC, tenancy por organizationId, 404 e propagação de erro), além do
 * mount de `reportRoutes`. Os demais módulos pesados do router são mockados — o foco é o contrato
 * HTTP, não o serviço.
 */
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  listFailed: vi.fn(),
  retry: vi.fn(),
  prisma: { marker: 'default-prisma' },
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../lib/prisma.js', () => ({ prisma: m.prisma }));
vi.mock('../../../../lib/logger.js', () => ({ logger: m.logger }));
// intelligence.routes.ts importa estas funções nomeadas ao montar as rotas (nenhuma é chamada aqui).
vi.mock('../../../../lib/ai/features.js', () => ({
  analyzeCompetitors: vi.fn(),
  analyzeSentiment: vi.fn(),
  categorizeLead: vi.fn(),
  createColdCallScript: vi.fn(),
  draftFollowUp: vi.fn(),
  evaluateDealRisk: vi.fn(),
  extractActionItems: vi.fn(),
  extractKeywords: vi.fn(),
  generateElevatorPitch: vi.fn(),
  generateEmailDraft: vi.fn(),
  generateLinkedInMessage: vi.fn(),
  generateMeetingAgenda: vi.fn(),
  generateObjectionHandling: vi.fn(),
  identifyPainPoints: vi.fn(),
  predictConversionScore: vi.fn(),
  scoreLeadQuality: vi.fn(),
  suggestNextAction: vi.fn(),
  summarizeLead: vi.fn(),
  summarizeMeetingNotes: vi.fn(),
  translateText: vi.fn(),
}));
vi.mock('../../../../lib/ai/gateway.js', () => ({
  getGroqTelemetrySnapshot: vi.fn(),
  logAiUsage: vi.fn(),
  createRequestAbortSignal: () => ({ signal: new AbortController().signal, cleanup: () => {} }),
  runWithinRequestBudget: async (_budget: unknown, op: () => Promise<unknown>) => op(),
}));
vi.mock('../../../../lib/queue/index.js', () => ({ leadsQueue: {} }));
vi.mock('../../services/ai.service.js', () => ({ aiService: {} }));
vi.mock('../../services/ai-settings.service.js', () => ({
  listAiSettings: vi.fn(),
  saveAiSettings: vi.fn(),
}));
vi.mock('../../services/assistant-history.service.js', () => ({
  appendAssistantTurn: vi.fn(),
  listAssistantHistory: vi.fn(),
}));
vi.mock('../../services/guardrails.service.js', () => ({
  assertPiiExternalConsent: vi.fn(),
  PiiConsentRequiredError: class extends Error {},
}));
vi.mock('../../services/pending-actions.service.js', () => ({
  approvePendingAction: vi.fn(),
  discardPendingAction: vi.fn(),
  listActionsAwaitingOutcome: vi.fn(),
  listFailedApprovedActions: (...a: unknown[]) => m.listFailed(...a),
  listPendingActions: vi.fn(),
  recordActionOutcome: vi.fn(),
  retryPendingAction: (...a: unknown[]) => m.retry(...a),
}));
vi.mock('../../services/roleplay-session.service.js', () => ({
  finishRoleplaySession: vi.fn(),
  listRoleplaySessions: vi.fn(),
}));
vi.mock('../../services/studio/generators/assistant.js', () => ({
  generateAssistantStream: vi.fn(),
}));
vi.mock('../../services/studio.service.js', async () => {
  const { z } = await import('zod');
  return {
    assistantRequestSchema: z.object({}).passthrough(),
    studioGenerationSchema: z.object({}).passthrough(),
    studioService: {},
  };
});
vi.mock('../../services/winLossAnalysis.worker.js', () => ({
  analyzeOrgWinLoss: vi.fn(),
  persistWinLossReport: vi.fn(),
}));
vi.mock('../ai-suite.routes.js', () => ({ aiSuiteRouter: express.Router() }));
vi.mock('../swarm-observability.routes.js', () => ({
  swarmObservabilityRoutes: express.Router(),
}));
vi.mock('../report.routes.js', () => {
  const router = express.Router();
  router.get('/report/latest', (_req, res) => {
    res.json({ mounted: true });
  });
  return { reportRoutes: router };
});

const { intelligenceRoutes: routerUnderTest } = await import('../intelligence.routes.js');

function buildApp(opts: { role?: string; organizationId?: string; db?: unknown } = {}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const r = req as unknown as Record<string, unknown>;
    r.user = {
      id: 'u1',
      organizationId: opts.organizationId ?? 'org-a',
      role: opts.role ?? 'SDR',
    };
    if (opts.db) r.db = opts.db;
    next();
  });
  app.use('/api/intelligence', routerUnderTest);
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ success: false, error: err.message });
    },
  );
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /pending/failed', () => {
  it('lista ações com falha usando o tenant do usuário e o cliente prisma padrão', async () => {
    m.listFailed.mockResolvedValue([{ id: 'a1' }]);

    const res = await request(buildApp({ organizationId: 'org-a' })).get(
      '/api/intelligence/pending/failed',
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { actions: [{ id: 'a1' }] } });
    expect(m.listFailed).toHaveBeenCalledWith(m.prisma, 'org-a');
  });

  it('prefere o cliente transacional/RLS de req.db quando presente', async () => {
    m.listFailed.mockResolvedValue([]);
    const db = { marker: 'tenant-db' };

    await request(buildApp({ organizationId: 'org-b', db })).get(
      '/api/intelligence/pending/failed',
    );

    expect(m.listFailed).toHaveBeenCalledWith(db, 'org-b');
  });

  it('nega VISUALIZADOR com 403 sem consultar o serviço', async () => {
    const res = await request(buildApp({ role: 'VISUALIZADOR' })).get(
      '/api/intelligence/pending/failed',
    );

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(m.listFailed).not.toHaveBeenCalled();
  });

  it.each(['ADMIN', 'GESTOR', 'CLOSER', 'SDR'])('permite o papel %s', async (role) => {
    m.listFailed.mockResolvedValue([]);
    const res = await request(buildApp({ role })).get('/api/intelligence/pending/failed');
    expect(res.status).toBe(200);
  });

  it('erro do serviço é logado e propagado (sem lista vazia enganosa)', async () => {
    m.listFailed.mockRejectedValue(new Error('db down'));

    const res = await request(buildApp()).get('/api/intelligence/pending/failed');

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('db down');
    expect(m.logger.error).toHaveBeenCalled();
  });
});

describe('POST /pending/:id/retry', () => {
  it('reexecuta a ação e devolve action + execution, escopado por organização', async () => {
    m.retry.mockResolvedValue({
      action: { id: 'a1' },
      execution: { sent: true },
    });

    const res = await request(buildApp({ organizationId: 'org-a' })).post(
      '/api/intelligence/pending/a1/retry',
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { action: { id: 'a1' }, execution: { sent: true } },
    });
    expect(m.retry).toHaveBeenCalledWith(m.prisma, 'org-a', 'a1');
  });

  it('retorna 404 quando a ação não existe no tenant (acesso cruzado indistinguível)', async () => {
    m.retry.mockResolvedValue(null);

    const res = await request(buildApp({ organizationId: 'org-b' })).post(
      '/api/intelligence/pending/de-outra-org/retry',
    );

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: 'Ação aprovada elegível para retry não encontrada.',
    });
    expect(m.retry).toHaveBeenCalledWith(m.prisma, 'org-b', 'de-outra-org');
  });

  it('execução que falhou novamente é reportada, não mascarada como sucesso', async () => {
    m.retry.mockResolvedValue({
      action: { id: 'a1' },
      execution: { sent: false, reason: 'smtp indisponível' },
    });

    const res = await request(buildApp()).post('/api/intelligence/pending/a1/retry');

    expect(res.body.data.execution).toEqual({ sent: false, reason: 'smtp indisponível' });
  });

  it('nega VISUALIZADOR com 403 sem reexecutar', async () => {
    const res = await request(buildApp({ role: 'VISUALIZADOR' })).post(
      '/api/intelligence/pending/a1/retry',
    );
    expect(res.status).toBe(403);
    expect(m.retry).not.toHaveBeenCalled();
  });

  it('erro do serviço é logado e propagado', async () => {
    m.retry.mockRejectedValue(new Error('boom'));

    const res = await request(buildApp()).post('/api/intelligence/pending/a1/retry');

    expect(res.status).toBe(500);
    expect(m.logger.error).toHaveBeenCalled();
  });
});

describe('montagem de reportRoutes', () => {
  it('expõe as rotas de relatório sob o mesmo router de inteligência', async () => {
    const res = await request(buildApp()).get('/api/intelligence/report/latest');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mounted: true });
  });
});
