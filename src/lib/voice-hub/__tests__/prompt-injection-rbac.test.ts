import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

// Mock dos controllers: o que se prova aqui é só o portão de RBAC das rotas que gravam/consomem o
// system prompt (POST /chat, escrita em /agents*, conhecimento) — nenhum handler roda para 403.
const ok = vi.fn((_req: express.Request, res: express.Response) =>
  res.status(200).json({ ok: true }),
);
vi.mock('../controllers/ai.controller.js', () => ({
  chatHandler: ok,
  generateMusicHandler: ok,
  generateVideoHandler: ok,
  videoStatusHandler: ok,
  videoDownloadHandler: ok,
  refactorWorkflowHandler: ok,
  generateWorkflowHandler: ok,
  getAiConsentHandler: ok,
  setAiConsentHandler: ok,
}));
vi.mock('../controllers/agent.controller.js', () => ({
  listAgentsHandler: ok,
  getAgentHandler: ok,
  createAgentHandler: ok,
  updateAgentConfigHandler: ok,
  deleteAgentHandler: ok,
}));
vi.mock('../controllers/knowledge.controller.js', () => ({
  addKnowledgeDocumentHandler: ok,
  uploadKnowledgeDocumentHandler: ok,
  testRagQueryHandler: ok,
}));
vi.mock('../middlewares/aiConsent.js', () => ({
  requireAiProviderConsent: (_q: unknown, _s: unknown, next: () => void) => next(),
}));
vi.mock('../middlewares/rateLimit.js', () => ({
  createRateLimiter: () => (_q: unknown, _s: unknown, next: () => void) => next(),
}));

const aiRoutes = (await import('../routes/ai.routes.js')).default;
const agentRoutes = (await import('../routes/agent.routes.js')).default;

function appAs(role: string | null) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (role) {
      (req as unknown as { user: unknown }).user = {
        id: 'u1',
        organizationId: 'org-1',
        role,
      };
    }
    next();
  });
  app.use('/api', aiRoutes);
  app.use('/api', agentRoutes);
  return app;
}

const WRITES: Array<['post' | 'put' | 'delete', string]> = [
  ['post', '/api/chat'],
  ['post', '/api/agents'],
  ['put', '/api/agents/a1/config'],
  ['delete', '/api/agents/a1'],
  ['post', '/api/agents/a1/knowledge'],
  ['post', '/api/agents/a1/knowledge/upload'],
  ['post', '/api/agents/a1/rag/test'],
];

describe('voice-hub: rotas que controlam o system prompt exigem admin', () => {
  for (const [method, path] of WRITES) {
    it(`${method.toUpperCase()} ${path} → 403 para VISUALIZADOR`, async () => {
      const res = await request(appAs('VISUALIZADOR'))[method](path).send({});
      expect(res.status).toBe(403);
    });

    it(`${method.toUpperCase()} ${path} → 403 para GESTOR (supervisor, não admin)`, async () => {
      const res = await request(appAs('GESTOR'))[method](path).send({});
      expect(res.status).toBe(403);
    });

    it(`${method.toUpperCase()} ${path} → 200 para ADMIN`, async () => {
      const res = await request(appAs('ADMIN'))[method](path).send({});
      expect(res.status).toBe(200);
    });

    it(`${method.toUpperCase()} ${path} → 401 sem sessão`, async () => {
      const res = await request(appAs(null))[method](path).send({});
      expect(res.status).toBe(401);
    });
  }

  it('leitura de agentes continua aberta a VISUALIZADOR', async () => {
    const res = await request(appAs('VISUALIZADOR')).get('/api/agents');
    expect(res.status).toBe(200);
  });
});
