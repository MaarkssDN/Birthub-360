/**
 * Cobertura do PR #549 para intelligence.routes.ts (152/288 linhas descobertas no
 * SonarCloud). O arquivo intelligence.routes.test.ts já trava autorização de
 * ai-settings/pending/approve/toolkit/win-loss/search; aqui cobrimos os demais
 * endpoints: telemetria Groq, studio (+stream SSE), ferramentas customizadas,
 * histórico chatbook/roleplay, geração de conteúdo, qualify (fila + agente SDR),
 * pending list/awaiting-outcome/outcome e os caminhos de erro do toolkit.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const mocks = vi.hoisted(() => ({
  listAiSettings: vi.fn(),
  saveAiSettings: vi.fn(),
  searchChunks: vi.fn(),
  listPendingActions: vi.fn(),
  approvePendingAction: vi.fn(),
  discardPendingAction: vi.fn(),
  listActionsAwaitingOutcome: vi.fn(),
  recordActionOutcome: vi.fn(),
  analyzeOrgWinLoss: vi.fn(),
  persistWinLossReport: vi.fn(),
  reportFindFirst: vi.fn(),
  customAiToolFindMany: vi.fn(),
  customAiToolCreate: vi.fn(),
  customAiToolDeleteMany: vi.fn(),
  getGroqTelemetrySnapshot: vi.fn(),
  logAiUsage: vi.fn(),
  listAssistantHistory: vi.fn(),
  appendAssistantTurn: vi.fn(),
  generateAssistantStream: vi.fn(),
  finishRoleplaySession: vi.fn(),
  listRoleplaySessions: vi.fn(),
  studioGenerate: vi.fn(),
  aiServiceGenerateContent: vi.fn(),
  leadsQueueGetJob: vi.fn(),
  leadsQueueAdd: vi.fn(),
  loadAgentMemory: vi.fn(),
  sdrRun: vi.fn(),
  summarizeLead: vi.fn(),
  generateEmailDraft: vi.fn(),
  env: {
    AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: undefined as unknown,
    PLATFORM_OPERATOR_TOKEN: undefined as string | undefined,
    NODE_ENV: 'test',
  },
}));

vi.mock('@/config/env', () => ({ env: mocks.env }));

vi.mock('@/features/intelligence/services/ai-settings.service', () => ({
  listAiSettings: (...a: unknown[]) => mocks.listAiSettings(...a),
  saveAiSettings: (...a: unknown[]) => mocks.saveAiSettings(...a),
}));

vi.mock('@/features/intelligence/services/vector-search.service', () => ({
  VectorSearchService: { searchChunks: (...a: unknown[]) => mocks.searchChunks(...a) },
}));

vi.mock('@/features/intelligence/services/pending-actions.service', () => ({
  listPendingActions: (...a: unknown[]) => mocks.listPendingActions(...a),
  approvePendingAction: (...a: unknown[]) => mocks.approvePendingAction(...a),
  discardPendingAction: (...a: unknown[]) => mocks.discardPendingAction(...a),
  listActionsAwaitingOutcome: (...a: unknown[]) => mocks.listActionsAwaitingOutcome(...a),
  recordActionOutcome: (...a: unknown[]) => mocks.recordActionOutcome(...a),
}));

vi.mock('@/features/intelligence/services/winLossAnalysis.worker', () => ({
  analyzeOrgWinLoss: (...a: unknown[]) => mocks.analyzeOrgWinLoss(...a),
  persistWinLossReport: (...a: unknown[]) => mocks.persistWinLossReport(...a),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    report: { findFirst: (...a: unknown[]) => mocks.reportFindFirst(...a) },
    customAiTool: {
      findMany: (...a: unknown[]) => mocks.customAiToolFindMany(...a),
      create: (...a: unknown[]) => mocks.customAiToolCreate(...a),
      deleteMany: (...a: unknown[]) => mocks.customAiToolDeleteMany(...a),
    },
  },
}));

vi.mock('@/lib/ai/gateway', () => ({
  getGroqTelemetrySnapshot: (...a: unknown[]) => mocks.getGroqTelemetrySnapshot(...a),
  logAiUsage: (...a: unknown[]) => mocks.logAiUsage(...a),
}));

vi.mock('@/features/intelligence/services/assistant-history.service', () => ({
  listAssistantHistory: (...a: unknown[]) => mocks.listAssistantHistory(...a),
  appendAssistantTurn: (...a: unknown[]) => mocks.appendAssistantTurn(...a),
}));

vi.mock('@/features/intelligence/services/studio/generators/assistant', () => ({
  generateAssistantStream: (...a: unknown[]) => mocks.generateAssistantStream(...a),
}));

vi.mock('@/features/intelligence/services/roleplay-session.service', () => ({
  finishRoleplaySession: (...a: unknown[]) => mocks.finishRoleplaySession(...a),
  listRoleplaySessions: (...a: unknown[]) => mocks.listRoleplaySessions(...a),
}));

vi.mock('@/features/intelligence/services/studio.service', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('@/features/intelligence/services/studio.service')>();
  return {
    ...mod,
    studioService: { generate: (...a: unknown[]) => mocks.studioGenerate(...a) },
  };
});

vi.mock('@/features/intelligence/services/ai.service', () => ({
  aiService: { generateContent: (...a: unknown[]) => mocks.aiServiceGenerateContent(...a) },
}));

vi.mock('@/lib/queue/index', () => ({
  leadsQueue: {
    getJob: (...a: unknown[]) => mocks.leadsQueueGetJob(...a),
    add: (...a: unknown[]) => mocks.leadsQueueAdd(...a),
  },
}));

vi.mock('@/features/intelligence/agents/agentMemory.store', () => ({
  loadAgentMemory: (...a: unknown[]) => mocks.loadAgentMemory(...a),
}));

vi.mock('@/features/intelligence/agents/sdrQualification.agent', () => ({
  SDRQualificationAgent: class {
    run(...a: unknown[]) {
      return mocks.sdrRun(...a);
    }
  },
}));

vi.mock('@/lib/ai/features', () => ({
  summarizeLead: (...a: unknown[]) => mocks.summarizeLead(...a),
  generateEmailDraft: (...a: unknown[]) => mocks.generateEmailDraft(...a),
  predictConversionScore: vi.fn(),
  generateMeetingAgenda: vi.fn(),
  draftFollowUp: vi.fn(),
  scoreLeadQuality: vi.fn(),
  suggestNextAction: vi.fn(),
  generateObjectionHandling: vi.fn(),
  analyzeCompetitors: vi.fn(),
  generateElevatorPitch: vi.fn(),
  identifyPainPoints: vi.fn(),
  createColdCallScript: vi.fn(),
  summarizeMeetingNotes: vi.fn(),
  generateLinkedInMessage: vi.fn(),
  evaluateDealRisk: vi.fn(),
  analyzeSentiment: vi.fn(),
  extractKeywords: vi.fn(),
  categorizeLead: vi.fn(),
  translateText: vi.fn(),
  extractActionItems: vi.fn(),
}));

import { intelligenceRoutes } from '@/features/intelligence/routes/intelligence.routes';
import { errorHandler } from '@/shared/middlewares/errorHandler';

function buildApp(role = 'ADMIN') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string; organizationId: string; role: string } }).user = {
      id: 'test-user',
      organizationId: 'test-org-id',
      role,
    };
    next();
  });
  app.use('/api/intelligence', intelligenceRoutes);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'test-org-id';
  mocks.env.PLATFORM_OPERATOR_TOKEN = undefined;
  mocks.listPendingActions.mockResolvedValue([]);
  mocks.listActionsAwaitingOutcome.mockResolvedValue([]);
  mocks.listAssistantHistory.mockResolvedValue([]);
  mocks.listRoleplaySessions.mockResolvedValue([]);
  mocks.customAiToolFindMany.mockResolvedValue([]);
  mocks.reportFindFirst.mockResolvedValue(null);
  mocks.getGroqTelemetrySnapshot.mockResolvedValue({ ttftMs: 42 });
  mocks.generateAssistantStream.mockImplementation(
    async (_req: unknown, onDelta: (c: string) => void) => {
      onDelta('Olá');
      return { answer: 'Olá, como posso ajudar?', capability: 'assistant' };
    },
  );
  mocks.sdrRun.mockResolvedValue(undefined);
  mocks.leadsQueueGetJob.mockResolvedValue(null);
  mocks.leadsQueueAdd.mockResolvedValue({ id: 'job-1' });
});

afterEach(() => {
  mocks.env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
});

describe('GET /api/intelligence/telemetry/groq', () => {
  it('devolve o snapshot de telemetria da org', async () => {
    const res = await request(buildApp()).get('/api/intelligence/telemetry/groq');
    expect(res.status).toBe(200);
    expect(res.body.data.ttftMs).toBe(42);
    expect(mocks.getGroqTelemetrySnapshot).toHaveBeenCalledWith('test-org-id');
  });
});

describe('POST /api/intelligence/studio', () => {
  const assistantBody = {
    kind: 'assistant',
    brand: { name: 'Marca', description: 'Desc' },
    inputs: { question: 'Como melhorar follow-up?', mode: 'general' },
  };

  it('gera artefato do Studio com sucesso', async () => {
    mocks.studioGenerate.mockResolvedValue({ html: '<p>x</p>' });
    const res = await request(buildApp()).post('/api/intelligence/studio').send(assistantBody);
    expect(res.status).toBe(200);
    expect(res.body.result).toEqual({ html: '<p>x</p>' });
    expect(mocks.studioGenerate).toHaveBeenCalledWith(assistantBody);
  });

  it('rejeita payload inválido com 400', async () => {
    const res = await request(buildApp()).post('/api/intelligence/studio').send({ kind: 'nope' });
    expect(res.status).toBe(400);
    expect(mocks.studioGenerate).not.toHaveBeenCalled();
  });
});

describe('ferramentas customizadas /tools/custom', () => {
  it('GET lista ferramentas da organização', async () => {
    mocks.customAiToolFindMany.mockResolvedValue([{ id: 't1', name: 'Tool' }]);
    const res = await request(buildApp()).get('/api/intelligence/tools/custom');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(mocks.customAiToolFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'test-org-id' } }),
    );
  });

  it('POST cria ferramenta e valida campos obrigatórios', async () => {
    mocks.customAiToolCreate.mockResolvedValue({ id: 't2', name: 'Nova' });
    const res = await request(buildApp())
      .post('/api/intelligence/tools/custom')
      .send({ name: 'Nova', category: 'sales', prompt: 'prompt' });
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe('t2');
    expect(mocks.customAiToolCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: 'test-org-id', name: 'Nova' }),
      }),
    );

    const bad = await request(buildApp())
      .post('/api/intelligence/tools/custom')
      .send({ name: 'x' });
    expect(bad.status).toBe(400);
  });

  it('DELETE remove por id escopado à organização', async () => {
    mocks.customAiToolDeleteMany.mockResolvedValue({ count: 1 });
    const res = await request(buildApp()).delete('/api/intelligence/tools/custom/t9');
    expect(res.status).toBe(200);
    expect(mocks.customAiToolDeleteMany).toHaveBeenCalledWith({
      where: { id: 't9', organizationId: 'test-org-id' },
    });
  });
});

describe('GET /api/intelligence/chatbook/history', () => {
  it('exige brand=geral e devolve histórico', async () => {
    mocks.listAssistantHistory.mockResolvedValue([{ id: 'm1' }]);
    const res = await request(buildApp()).get(
      '/api/intelligence/chatbook/history?brand=geral',
    );
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(mocks.listAssistantHistory).toHaveBeenCalledWith('test-org-id', 'test-user', 'geral');

    const bad = await request(buildApp()).get('/api/intelligence/chatbook/history?brand=x');
    expect(bad.status).toBe(400);
  });
});

describe('POST /api/intelligence/studio/stream', () => {
  const streamBody = {
    kind: 'assistant',
    brandKey: 'geral',
    brand: { name: 'Marca', description: 'Desc' },
    inputs: { question: 'O que é BANT?', mode: 'general' },
  };

  it('transmite SSE e persiste os dois turnos', async () => {
    const res = await request(buildApp()).post('/api/intelligence/studio/stream').send(streamBody);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: delta');
    expect(res.text).toContain('event: end');
    expect(mocks.appendAssistantTurn).toHaveBeenCalledWith(
      'test-org-id',
      'test-user',
      'geral',
      'O que é BANT?',
      'Olá, como posso ajudar?',
    );
  });

  it('rejeita sem brandKey com 400', async () => {
    const res = await request(buildApp())
      .post('/api/intelligence/studio/stream')
      .send({ ...streamBody, brandKey: undefined });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('brandKey');
  });
});

describe('roleplay finish/history', () => {
  const finishBody = {
    brand: 'geral',
    brandName: 'Marca',
    brandDescription: 'Desc da marca',
    personaId: 'p1',
    personaLabel: 'CFO Cético',
    personaKey: 'skeptical_cfo',
    difficulty: 'medio',
    durationSeconds: 120,
    transcript: [{ sender: 'user', text: 'Olá' }],
    turnEvaluations: [{ clarity: 80, objectionHandling: 70, total: 75, feedback: 'ok' }],
  };

  it('POST /roleplay/finish persiste e devolve avaliação', async () => {
    mocks.finishRoleplaySession.mockResolvedValue({ sessionId: 's1', evaluation: 'bom' });
    const res = await request(buildApp()).post('/api/intelligence/roleplay/finish').send(finishBody);
    expect(res.status).toBe(200);
    expect(res.body.data.sessionId).toBe('s1');
    expect(mocks.finishRoleplaySession).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'test-org-id', userId: 'test-user' }),
    );
  });

  it('GET /roleplay/history valida brand e lista sessões', async () => {
    mocks.listRoleplaySessions.mockResolvedValue([{ id: 's1' }]);
    const res = await request(buildApp()).get('/api/intelligence/roleplay/history?brand=geral');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);

    const bad = await request(buildApp()).get('/api/intelligence/roleplay/history?brand=x');
    expect(bad.status).toBe(400);
  });
});

describe('POST /api/intelligence/ (geração de conteúdo)', () => {
  it('devolve resultado do aiService.generateContent', async () => {
    mocks.aiServiceGenerateContent.mockResolvedValue('conteúdo gerado');
    const res = await request(buildApp())
      .post('/api/intelligence/')
      .send({ tool: 'email', competitor: 'Concorrente', brandId: 'geral' });
    expect(res.status).toBe(200);
    expect(res.body.data.result).toBe('conteúdo gerado');
    expect(mocks.aiServiceGenerateContent).toHaveBeenCalledWith(
      'email',
      undefined,
      expect.objectContaining({ organizationId: 'test-org-id', brandId: 'geral' }),
    );
  });

  it('mapeia "Invalid tool"/"Missing competitor" para 400', async () => {
    mocks.aiServiceGenerateContent.mockRejectedValue(new Error('Invalid tool'));
    const res = await request(buildApp())
      .post('/api/intelligence/')
      .send({ tool: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid tool');
  });
});

describe('POST /api/intelligence/qualify', () => {
  it('exige leadId e enfileira job determinístico', async () => {
    const bad = await request(buildApp()).post('/api/intelligence/qualify').send({});
    expect(bad.status).toBe(400);

    const res = await request(buildApp())
      .post('/api/intelligence/qualify')
      .send({ leadId: 'lead-1', companyInfo: 'info' });
    expect(res.status).toBe(202);
    expect(res.body.jobId).toBe('job-1');
    expect(mocks.leadsQueueGetJob).toHaveBeenCalledWith('qualify-lead:test-org-id:lead-1');
    expect(mocks.leadsQueueAdd).toHaveBeenCalledWith(
      'qualify-lead',
      { leadId: 'lead-1', companyInfo: 'info', organizationId: 'test-org-id' },
      { jobId: 'qualify-lead:test-org-id:lead-1' },
    );
  });

  it('reaproveita job já em andamento (waiting/active/delayed)', async () => {
    mocks.leadsQueueGetJob.mockResolvedValue({
      id: 'job-existing',
      getState: vi.fn().mockResolvedValue('active'),
    });
    const res = await request(buildApp())
      .post('/api/intelligence/qualify')
      .send({ leadId: 'lead-1' });
    expect(res.status).toBe(202);
    expect(res.body.jobId).toBe('job-existing');
    expect(mocks.leadsQueueAdd).not.toHaveBeenCalled();
  });

  it('remove job terminal antes de reusar o jobId', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    mocks.leadsQueueGetJob.mockResolvedValue({
      id: 'job-old',
      getState: vi.fn().mockResolvedValue('completed'),
      remove,
    });
    const res = await request(buildApp())
      .post('/api/intelligence/qualify')
      .send({ leadId: 'lead-1' });
    expect(res.status).toBe(202);
    expect(remove).toHaveBeenCalled();
    expect(mocks.leadsQueueAdd).toHaveBeenCalled();
  });
});

describe('agente SDR /agents/sdr', () => {
  it('POST /agents/sdr/qualify dispara agente em background', async () => {
    const bad = await request(buildApp())
      .post('/api/intelligence/agents/sdr/qualify')
      .send({});
    expect(bad.status).toBe(400);

    const res = await request(buildApp())
      .post('/api/intelligence/agents/sdr/qualify')
      .send({ leadId: 'lead-9', sessionId: 'sess-1' });
    expect(res.status).toBe(202);
    expect(mocks.sdrRun).toHaveBeenCalledWith('lead-9', 'sess-1');
  });

  it('GET /agents/sdr/status/:sessionId — pending/failed/completed', async () => {
    mocks.loadAgentMemory.mockResolvedValue(null);
    let res = await request(buildApp()).get('/api/intelligence/agents/sdr/status/s1');
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('pending');

    mocks.loadAgentMemory.mockResolvedValue({
      status: 'Failed',
      errorMessage: 'boom',
      messages: [],
    });
    res = await request(buildApp()).get('/api/intelligence/agents/sdr/status/s1');
    expect(res.body.status).toBe('failed');
    expect(res.body.error).toBe('boom');

    mocks.loadAgentMemory.mockResolvedValue({
      status: 'Completed',
      messages: [{ role: 'assistant' }],
    });
    res = await request(buildApp()).get('/api/intelligence/agents/sdr/status/s1');
    expect(res.body.status).toBe('completed');
    expect(res.body.messages).toHaveLength(1);
    expect(mocks.loadAgentMemory).toHaveBeenCalledWith({
      sessionId: 's1',
      agentType: 'SDR',
      organizationId: 'test-org-id',
    });
  });
});

describe('pending actions — leitura e outcome', () => {
  it('GET /pending lista ações pendentes da org', async () => {
    mocks.listPendingActions.mockResolvedValue([{ id: 'a1' }]);
    const res = await request(buildApp()).get('/api/intelligence/pending');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'a1' }]);
    expect(mocks.listPendingActions).toHaveBeenCalledWith(expect.anything(), 'test-org-id');
  });

  it('GET /pending/awaiting-outcome lista ações aguardando resultado', async () => {
    mocks.listActionsAwaitingOutcome.mockResolvedValue([{ id: 'a2' }]);
    const res = await request(buildApp()).get('/api/intelligence/pending/awaiting-outcome');
    expect(res.status).toBe(200);
    expect(res.body.data.actions).toEqual([{ id: 'a2' }]);
  });

  it('POST /pending/:id/outcome — sucesso, já registrado (409) e não encontrado (404)', async () => {
    mocks.recordActionOutcome.mockResolvedValue({ action: { id: 'a1' }, alreadyRecorded: false });
    let res = await request(buildApp())
      .post('/api/intelligence/pending/a1/outcome')
      .send({ status: 'POSITIVE', notes: 'fechou' });
    expect(res.status).toBe(200);
    expect(mocks.recordActionOutcome).toHaveBeenCalledWith(
      expect.anything(),
      'test-org-id',
      'a1',
      'test-user',
      { status: 'POSITIVE', notes: 'fechou' },
    );

    mocks.recordActionOutcome.mockResolvedValue({ action: { id: 'a1' }, alreadyRecorded: true });
    res = await request(buildApp())
      .post('/api/intelligence/pending/a1/outcome')
      .send({ status: 'NEGATIVE' });
    expect(res.status).toBe(409);

    mocks.recordActionOutcome.mockResolvedValue(null);
    res = await request(buildApp())
      .post('/api/intelligence/pending/a1/outcome')
      .send({ status: 'NEUTRAL' });
    expect(res.status).toBe(404);

    const bad = await request(buildApp())
      .post('/api/intelligence/pending/a1/outcome')
      .send({ status: 'MAYBE' });
    expect(bad.status).toBe(400);
  });

  it('POST /pending/:id/outcome exige papel autorizado', async () => {
    const res = await request(buildApp('VISUALIZADOR'))
      .post('/api/intelligence/pending/a1/outcome')
      .send({ status: 'POSITIVE' });
    expect(res.status).toBe(403);
    expect(mocks.recordActionOutcome).not.toHaveBeenCalled();
  });
});

describe('POST /api/intelligence/toolkit/execute — validações adicionais', () => {
  it('função desconhecida → 400', async () => {
    const res = await request(buildApp())
      .post('/api/intelligence/toolkit/execute')
      .send({ functionName: 'hackThePlanet', args: ['x'] });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Function not found');
  });

  it('aridade errada → 400 com mensagem de argumentos', async () => {
    const res = await request(buildApp())
      .post('/api/intelligence/toolkit/execute')
      .send({ functionName: 'summarizeLead', args: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('1 argumento');
    expect(mocks.summarizeLead).not.toHaveBeenCalled();
  });

  it('args com string vazia → 400', async () => {
    const res = await request(buildApp())
      .post('/api/intelligence/toolkit/execute')
      .send({ functionName: 'summarizeLead', args: ['   '] });
    expect(res.status).toBe(400);
    expect(mocks.summarizeLead).not.toHaveBeenCalled();
  });

  it('executa função de 2 argumentos com piiValues normalizados', async () => {
    mocks.generateEmailDraft.mockResolvedValue('rascunho');
    const res = await request(buildApp())
      .post('/api/intelligence/toolkit/execute')
      .send({
        functionName: 'generateEmailDraft',
        args: ['lead info', 'tom formal'],
        piiValues: [{ token: 'PERSON_1', value: 'João' }, { token: 'BAD' }, 42],
      });
    expect(res.status).toBe(200);
    expect(res.body.result).toBe('rascunho');
    // entrada não-objeto é descartada; token sem value é aceito (value opcional)
    expect(mocks.generateEmailDraft).toHaveBeenCalledWith(
      'lead info',
      'tom formal',
      [{ token: 'PERSON_1', value: 'João' }, { token: 'BAD' }],
    );
  });
});
