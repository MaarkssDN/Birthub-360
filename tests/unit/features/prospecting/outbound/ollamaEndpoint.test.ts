import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chatWithLLaMA3,
  checkOllamaConnection,
  enrichLeadWithPublicNewsAndScripts,
  generateCopiesWithEngine,
} from '@/features/prospecting/outbound/server/ai.js';
import { env } from '@/config/env.js';
import { chatRouter } from '@/features/prospecting/outbound/server/routes/chat.routes.js';
import { leadsRouter } from '@/features/prospecting/outbound/server/routes/leads.routes.js';
import { buildOllamaEndpoint } from '@/features/prospecting/outbound/server/ollamaEndpoint.js';
import type { AIConfig, DecisionMaker, Lead } from '@/features/prospecting/outbound/types.js';

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn(() => {
    throw new Error('External providers are not available in this test.');
  }),
}));

const routeDb = vi.hoisted(() => ({ exec: vi.fn(), run: vi.fn() }));
vi.mock('@/features/prospecting/outbound/server/db.js', () => ({
  getDatabase: vi.fn(async () => routeDb),
  saveDatabase: vi.fn(),
  logActivity: vi.fn(),
}));
vi.mock('@/features/prospecting/outbound/server/ai.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/prospecting/outbound/server/ai.js')>()),
  enrichLeadWithPublicNewsAndScripts: vi.fn(),
}));
vi.mock('@/features/prospecting/outbound/server/evidence.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/prospecting/outbound/server/evidence.js')>()),
  getFieldEvidence: vi.fn(async () => []),
}));
vi.mock('@/features/prospecting/outbound/server/utils/formatLead.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/prospecting/outbound/server/utils/formatLead.js')>()),
  upsertMessageWithVersioning: vi.fn(async () => ({ content: '', skipped: false })),
}));

const config: AIConfig = {
  provider: 'ollama',
  ollamaModel: 'llama3',
  groqApiKey: '',
  groqModel: '',
  geminiModel: '',
  temperature: 0.7,
  maxTokens: 200,
};
const lead: Lead = {
  id: 'fixture-lead',
  name: 'Empresa de teste',
  address: '',
  domain: '',
  phone: '',
  website: '',
  rating: 0,
  total_ratings: 0,
  decision_makers: [],
};
const decisionMaker: DecisionMaker = { name: '', email: '', title: '', linkedin: '' };

describe('Outbound Ollama operator endpoint', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    routeDb.exec.mockReset();
    routeDb.run.mockReset();
    fetchMock.mockRejectedValue(new Error('Unexpected outbound request in this test.'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('OLLAMA_BASE_URL', '');
    vi.stubEnv('OLLAMA_HOST', '');
  });
  afterEach(() => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('checks the documented default local service without following redirects', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ models: [{ name: 'llama3:latest' }] }));
    await expect(checkOllamaConnection()).resolves.toMatchObject({
      online: true,
      hasRequestedModel: true,
      availableModels: ['llama3:latest'],
    });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'http://localhost:11434/api/tags',
      expect.objectContaining({ redirect: 'error' }),
    );
  });

  it('uses the operator HTTPS base and preserves a proxy prefix regardless of legacy hints', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'https://inference.example.invalid/ollama/');
    vi.stubEnv('OLLAMA_HOST', 'http://localhost:14001');
    fetchMock.mockResolvedValueOnce(Response.json({ message: { content: 'Resposta simulada' } }));
    await expect(
      chatWithLLaMA3([], 'Qual é o status?', {
        ...config,
        ollamaUrl: 'https://other.example.invalid/legacy',
      }),
    ).resolves.toMatchObject({ text: 'Resposta simulada', modelUsed: 'Ollama (llama3)' });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://inference.example.invalid/ollama/api/chat',
      expect.objectContaining({ method: 'POST', redirect: 'error' }),
    );
  });

  it('keeps the operator HTTP alias and model/JSON settings for copy generation', async () => {
    vi.stubEnv('OLLAMA_HOST', 'http://localhost:14001/');
    fetchMock.mockResolvedValueOnce(
      Response.json({ message: { content: JSON.stringify({ cold_call: 'Roteiro simulado' }) } }),
    );
    await expect(
      generateCopiesWithEngine(
        lead,
        'Pitch de teste',
        { ...config, ollamaUrl: 'https://other.example.invalid/legacy' },
        decisionMaker,
      ),
    ).resolves.toMatchObject({ engineUsed: 'Ollama (llama3)' });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'http://localhost:14001/api/chat',
      expect.objectContaining({ method: 'POST', redirect: 'error' }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      format: 'json',
      model: 'llama3',
      stream: false,
    });
  });

  it('status ignores legacy URL input and never discloses the operator service address', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'https://inference.example.invalid/primary');
    const route = chatRouter.stack.find((layer) => layer.route?.path === '/ollama/status');
    const handler = route?.route?.stack.at(-1)?.handle;
    if (!handler) throw new Error('Handler da rota de teste não encontrado.');
    const req = {
      body: { url: 'https://other.example.invalid/legacy', model: 'llama3' },
    } as unknown as Request;
    const json = vi.fn();
    const res = { json } as unknown as Response;

    fetchMock.mockResolvedValueOnce(Response.json({ models: [{ name: 'llama3:latest' }] }));
    await handler(req, res, vi.fn());
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://inference.example.invalid/primary/api/tags',
      expect.objectContaining({ redirect: 'error' }),
    );
    expect(json).toHaveBeenCalledWith({
      online: true,
      hasRequestedModel: true,
      availableModels: ['llama3:latest'],
      latencyMs: expect.any(Number),
      message: 'Ollama conectado.',
    });

    fetchMock.mockRejectedValueOnce(new Error('Network error with internal service metadata.'));
    await handler(req, res, vi.fn());
    expect(json).toHaveBeenLastCalledWith({
      online: false,
      hasRequestedModel: false,
      availableModels: [],
      latencyMs: expect.any(Number),
      message: 'Não foi possível conectar ao endpoint Ollama autorizado pelo servidor.',
    });
  });

  it('chat treats a different legacy URL as omitted and completes normal persistence', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'https://inference.example.invalid/primary');
    routeDb.run.mockClear();
    routeDb.exec.mockResolvedValueOnce([{ values: [] }]).mockResolvedValueOnce([{ values: [] }]);
    fetchMock.mockResolvedValueOnce(Response.json({ message: { content: 'Resposta simulada' } }));
    const route = chatRouter.stack.find((layer) => layer.route?.path === '/chat');
    const handler = route?.route?.stack.at(-1)?.handle;
    if (!handler) throw new Error('Handler da rota de teste não encontrado.');
    const req = {
      body: {
        message: 'Mensagem simulada',
        aiConfig: { ...config, ollamaUrl: 'https://other.example.invalid/legacy' },
      },
      outboundUser: { company: 'tenant-fixture' },
    } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { json, status } as unknown as Response;
    await handler(req, res, vi.fn());

    expect(status).not.toHaveBeenCalled();
    expect(routeDb.run).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://inference.example.invalid/primary/api/chat',
      expect.objectContaining({ method: 'POST', redirect: 'error' }),
    );
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ reply: 'Resposta simulada', modelUsed: 'Ollama (llama3)' }),
    );
  });

  it('enrich-news omits any caller hint when aiConfig is omitted and the operator uses a custom base', async () => {
    const operatorBase = 'https://inference.example.invalid/ollama';
    vi.stubEnv('OLLAMA_BASE_URL', operatorBase);
    routeDb.exec.mockResolvedValueOnce([
      { columns: ['id', 'name'], values: [['fixture-lead', 'Empresa de teste']] },
    ]);
    const enrich = vi.mocked(enrichLeadWithPublicNewsAndScripts);
    enrich.mockResolvedValueOnce({
      news_dossier: {
        company_overview: '',
        recent_news: [],
        decision_maker_insights: '',
        commercial_hooks: [],
      },
      copies: { cold_call: '', cold_email: '', whatsapp: '', linkedin: '' },
      engineUsed: 'Motor simulado',
      personalization_level: 'low',
    });

    // Invoke the route handler with synthetic session/response objects, without a socket
    // or any provider request. Authentication and tenant gate tests remain separate.
    const route = leadsRouter.stack.find((layer) => layer.route?.path === '/leads/:id/enrich-news');
    const handler = route?.route?.stack.at(-1)?.handle;
    if (!handler) throw new Error('Handler da rota de teste não encontrado.');
    const req = {
      params: { id: 'fixture-lead' },
      body: {},
      outboundUser: { company: 'tenant-fixture' },
    } as unknown as Request;
    const json = vi.fn();
    const res = { json, status: vi.fn(() => ({ json })) } as unknown as Response;
    await handler(req, res, vi.fn());

    expect(enrich).toHaveBeenCalledOnce();
    const forwardedConfig = enrich.mock.calls[0][2];
    expect(forwardedConfig).toMatchObject({ provider: 'ollama', ollamaModel: 'llama3' });
    expect(forwardedConfig).not.toHaveProperty('ollamaUrl');
    expect(buildOllamaEndpoint('api/chat')).toBe(operatorBase + '/api/chat');
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { path: '/chat', router: chatRouter, body: { message: 'Teste' }, dbReads: 0 },
    {
      path: '/leads/:id/generate-copies',
      router: leadsRouter,
      body: { aiConfig: config },
      dbReads: 1,
    },
  ])('invalid operator config rejects Ollama mutations on $path', async ({
    path,
    router,
    body,
    dbReads,
  }) => {
    vi.stubEnv('OLLAMA_BASE_URL', 'configuração inválida de teste');
    if (dbReads) {
      routeDb.exec.mockResolvedValueOnce([
        { columns: ['id', 'name'], values: [['fixture-lead', 'Empresa de teste']] },
      ]);
    }
    const route = router.stack.find((layer) => layer.route?.path === path);
    const handler = route?.route?.stack.at(-1)?.handle;
    if (!handler) throw new Error('Handler da rota de teste não encontrado.');
    const req = {
      body,
      params: { id: 'fixture-lead' },
      outboundUser: { company: 'tenant-fixture' },
    } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    await handler(req, { json, status } as unknown as Response, vi.fn());

    expect(status).toHaveBeenCalledExactlyOnceWith(500);
    expect(json).toHaveBeenCalledExactlyOnceWith({
      error: 'Endpoint Ollama não autorizado pela configuração do servidor.',
    });
    expect(routeDb.exec).toHaveBeenCalledTimes(dbReads);
    expect(routeDb.run).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explicit Groq chat is unaffected by invalid Ollama configuration', async () => {
    // Groq é provedor externo: exige o mapa company → organizationId e a base legal LGPD dessa
    // organização (aiPiiConsent.service).
    vi.stubEnv('OUTBOUND_COMPANY_ORGANIZATION_MAP', 'tenant-fixture=org-fixture');
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-fixture';
    vi.stubEnv('OLLAMA_BASE_URL', 'configuração inválida de teste');
    routeDb.exec.mockResolvedValueOnce([{ values: [] }]).mockResolvedValueOnce([{ values: [] }]);
    fetchMock.mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: 'Resposta simulada' } }] }),
    );
    const route = chatRouter.stack.find((layer) => layer.route?.path === '/chat');
    const handler = route?.route?.stack.at(-1)?.handle;
    if (!handler) throw new Error('Handler da rota de teste não encontrado.');
    const req = {
      body: { message: 'Teste', aiConfig: { ...config, provider: 'groq' } },
      outboundUser: { company: 'tenant-fixture' },
    } as unknown as Request;
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    await handler(req, { json, status } as unknown as Response, vi.fn());

    expect(status).not.toHaveBeenCalled();
    expect(routeDb.run).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ reply: 'Resposta simulada', modelUsed: expect.stringContaining('Groq') }),
    );
  });

  it('fails closed for an invalid operator URL instead of falling back to localhost', () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'sem configuração válida');
    expect(() => buildOllamaEndpoint('api/tags')).toThrow('Endpoint Ollama não autorizado');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
