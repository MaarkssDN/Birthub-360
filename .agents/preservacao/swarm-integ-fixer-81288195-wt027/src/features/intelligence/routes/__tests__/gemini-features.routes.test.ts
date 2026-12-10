import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../../../shared/middlewares/errorHandler.js';

const mockEnv = vi.hoisted(() => ({
  AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: 'org-authorized',
  GEMINI_API_KEY: 'test-key',
}));
vi.mock('../../../../config/env.js', () => ({ env: mockEnv }));

const runCopilotInteractionMock = vi.fn();
const evaluateLeadOrDealDecisionsMock = vi.fn();
const synthesizeSalesSpeechMock = vi.fn();
const startDeepAccountResearchMock = vi.fn();
const getDeepResearchStatusMock = vi.fn();

vi.mock('../../services/geminiApiSuite.service.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/geminiApiSuite.service.js')>(
    '../../services/geminiApiSuite.service.js',
  );
  return {
    ...actual,
    runCopilotInteraction: (...args: unknown[]) => runCopilotInteractionMock(...args),
    evaluateLeadOrDealDecisions: (...args: unknown[]) => evaluateLeadOrDealDecisionsMock(...args),
    synthesizeSalesSpeech: (...args: unknown[]) => synthesizeSalesSpeechMock(...args),
    startDeepAccountResearch: (...args: unknown[]) => startDeepAccountResearchMock(...args),
    getDeepResearchStatus: (...args: unknown[]) => getDeepResearchStatusMock(...args),
  };
});

const { aiSuiteRouter } = await import('../ai-suite.routes.js');

function buildApp(user?: { id: string; organizationId: string; role: string }) {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (user) {
      (req as any).user = user;
    }
    next();
  });
  app.use('/api/intelligence/suite', aiSuiteRouter);
  app.use(errorHandler);
  return app;
}

describe('gemini-features.routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bloqueia VISUALIZADOR com 403 e organização sem consentimento LGPD com 403', async () => {
    const appViewer = buildApp({
      id: 'u1',
      organizationId: 'org-authorized',
      role: 'VISUALIZADOR',
    });
    const resViewer = await request(appViewer)
      .post('/api/intelligence/suite/gemini/copilot/interact')
      .send({ message: 'Olá' });
    expect(resViewer.status).toBe(403);

    const appNoConsent = buildApp({ id: 'u2', organizationId: 'org-no-consent', role: 'CLOSER' });
    const resNoConsent = await request(appNoConsent)
      .post('/api/intelligence/suite/gemini/copilot/interact')
      .send({ message: 'Olá' });
    expect(resNoConsent.status).toBe(403);
  });

  it('valida payload com Zod e retorna 400 em requisição inválida', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-authorized', role: 'CLOSER' });
    const res = await request(app)
      .post('/api/intelligence/suite/gemini/copilot/interact')
      .send({ message: '' });
    expect(res.status).toBe(400);
    expect(runCopilotInteractionMock).not.toHaveBeenCalled();
  });

  it('executa POST /copilot/interact, /decisions/evaluate, /tts/synthesize, /research/start e GET /research/:id', async () => {
    const app = buildApp({ id: 'u1', organizationId: 'org-authorized', role: 'CLOSER' });

    runCopilotInteractionMock.mockResolvedValueOnce({
      interactionId: 'int-1',
      text: 'Resposta do copiloto',
      model: 'gemini-4-hydrogen',
    });
    const r1 = await request(app)
      .post('/api/intelligence/suite/gemini/copilot/interact')
      .send({ message: 'Me ajude a responder objeção de preço' });
    expect(r1.status).toBe(200);
    expect(r1.body.data.interactionId).toBe('int-1');

    evaluateLeadOrDealDecisionsMock.mockResolvedValueOnce({
      model: 'gemini-decision-1',
      answers: { has_clear_need: { type: 'noul', noul: 0.9, confidence: 0.85 } },
    });
    const r2 = await request(app)
      .post('/api/intelligence/suite/gemini/decisions/evaluate')
      .send({ context: 'Cliente precisa reduzir CAC em 20% neste trimestre.' });
    expect(r2.status).toBe(200);
    expect(evaluateLeadOrDealDecisionsMock).toHaveBeenCalledTimes(1);

    synthesizeSalesSpeechMock.mockResolvedValueOnce({
      interactionId: 'tts-1',
      audioBase64: 'UklGRg==',
      mimeType: 'audio/wav',
      model: 'gemini-3.8-flash-tts',
    });
    const r3 = await request(app)
      .post('/api/intelligence/suite/gemini/tts/synthesize')
      .send({ segments: [{ text: 'Olá, tudo bem?', style: 'cordial' }] });
    expect(r3.status).toBe(200);
    expect(r3.body.data.mimeType).toBe('audio/wav');

    startDeepAccountResearchMock.mockResolvedValueOnce({
      interactionId: 'res-1',
      status: 'in_progress',
      agent: 'deep-research-preview-04-2026',
      reportText: null,
    });
    const r4 = await request(app)
      .post('/api/intelligence/suite/gemini/research/start')
      .send({ topic: 'Pesquisar stack tecnológica da Empresa Exemplo' });
    expect(r4.status).toBe(202);
    expect(r4.body.data.interactionId).toBe('res-1');

    getDeepResearchStatusMock.mockResolvedValueOnce({
      interactionId: 'res-1',
      status: 'completed',
      agent: 'deep-research-preview-04-2026',
      reportText: 'Relatório final',
    });
    const r5 = await request(app).get('/api/intelligence/suite/gemini/research/res-1');
    expect(r5.status).toBe(200);
    expect(r5.body.data.status).toBe('completed');
  });
});
