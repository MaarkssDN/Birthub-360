import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  invoke: vi.fn(),
  getAiModel: vi.fn(),
  logAiUsage: vi.fn(),
  redact: vi.fn(),
  streamText: vi.fn(),
  prisma: {
    report: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    auditLog: {
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
    },
    assistantMessage: { deleteMany: vi.fn() },
  },
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../lib/ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../lib/ai/gateway.js')>();
  return {
    getAiModel: (...a: unknown[]) => m.getAiModel(...a),
    logAiUsage: (...a: unknown[]) => m.logAiUsage(...a),
    createRequestAbortSignal: actual.createRequestAbortSignal,
    runWithinRequestBudget: actual.runWithinRequestBudget,
  };
});
vi.mock('../../../../lib/logger.js', () => ({ logger: m.logger }));
vi.mock('../../../../lib/prisma.js', () => ({ prisma: m.prisma }));
vi.mock('../../services/guardrails.service.js', () => ({
  redactAndTrackPiiLeak: (...a: unknown[]) => m.redact(...a),
}));
vi.mock('../../services/studio/shared.js', () => ({
  SYSTEM_RULES: 'REGRAS-SISTEMA',
  streamText: (...a: unknown[]) => m.streamText(...a),
}));

const { reportRoutes } = await import('../report.routes.js');

function buildApp(organizationId = 'org-a') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string; organizationId: string; role: string } }).user = {
      id: 'u1',
      organizationId,
      role: 'ADMIN',
    };
    next();
  });
  app.use('/api/intelligence', reportRoutes);
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      // Espelha o errorHandler real: respeita `statusCode` (AppError); erro simples segue 500.
      res
        .status((err as { statusCode?: number }).statusCode ?? 500)
        .json({ success: false, error: err.message });
    },
  );
  return app;
}

const metrics = { leads: 12, conversion: 0.3 };

beforeEach(() => {
  vi.clearAllMocks();
  m.getAiModel.mockReturnValue({ invoke: m.invoke });
  m.invoke.mockResolvedValue({
    content: 'Relatório bruto',
    response_metadata: { model: 'llama', tokenUsage: { total: 10 } },
  });
  m.redact.mockResolvedValue('Relatório saneado');
  m.prisma.auditLog.create.mockResolvedValue({ id: 'intent-1' });
  m.prisma.auditLog.updateMany.mockResolvedValue({ count: 1 });
  m.prisma.auditLog.deleteMany.mockResolvedValue({ count: 1 });
  m.prisma.auditLog.findMany.mockResolvedValue([]);
  m.prisma.report.create.mockResolvedValue({
    id: 'rep-1',
    content: 'Relatório saneado',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  });
});

describe('GET /report/latest', () => {
  it('retorna o último relatório ON_DEMAND somente da organização do usuário', async () => {
    m.prisma.report.findFirst.mockResolvedValue({ id: 'rep-9', content: 'x' });

    const res = await request(buildApp('org-a')).get('/api/intelligence/report/latest');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { id: 'rep-9', content: 'x' } });
    expect(m.prisma.report.findFirst).toHaveBeenCalledWith({
      where: { organizationId: 'org-a', source: 'ON_DEMAND' },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('isola tenants: outra organização consulta com o próprio organizationId', async () => {
    m.prisma.report.findFirst.mockResolvedValue(null);

    const res = await request(buildApp('org-b')).get('/api/intelligence/report/latest');

    expect(res.body).toEqual({ success: true, data: null });
    expect(m.prisma.report.findFirst.mock.calls[0]?.[0].where.organizationId).toBe('org-b');
  });

  it('propaga erro do banco ao errorHandler (sem resposta de sucesso falsa)', async () => {
    m.prisma.report.findFirst.mockRejectedValue(new Error('db down'));

    const res = await request(buildApp()).get('/api/intelligence/report/latest');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, error: 'db down' });
  });
});

describe('GET /report/daily-summaries', () => {
  it('lista até 14 resumos DAILY_AUTO da organização', async () => {
    m.prisma.report.findMany.mockResolvedValue([{ id: 'd1' }]);

    const res = await request(buildApp('org-a')).get('/api/intelligence/report/daily-summaries');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ id: 'd1' }] });
    expect(m.prisma.report.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-a', source: 'DAILY_AUTO' },
      orderBy: { createdAt: 'desc' },
      take: 14,
      select: { id: true, content: true, metrics: true, createdAt: true },
    });
  });

  it('retorna lista vazia quando não há resumos', async () => {
    m.prisma.report.findMany.mockResolvedValue([]);
    const res = await request(buildApp()).get('/api/intelligence/report/daily-summaries');
    expect(res.body).toEqual({ success: true, data: [] });
  });

  it('propaga erro do banco', async () => {
    m.prisma.report.findMany.mockRejectedValue(new Error('boom'));
    const res = await request(buildApp()).get('/api/intelligence/report/daily-summaries');
    expect(res.status).toBe(500);
  });
});

describe('POST /report', () => {
  it('gera, saneia PII, persiste com organizationId e devolve o relatório', async () => {
    const res = await request(buildApp('org-a')).post('/api/intelligence/report').send({ metrics });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      result: 'Relatório saneado',
      reportId: 'rep-1',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(m.getAiModel).toHaveBeenCalledWith('local-llama3-fast', 0.4, 'report_interpretation', {
      signal: expect.any(AbortSignal),
      deadlineAt: expect.any(Number),
    });
    const messages = m.invoke.mock.calls[0]?.[0] as Array<{ content: string }>;
    expect(messages[0]?.content).toContain('REGRAS-SISTEMA');
    expect(messages[1]?.content).toContain('"leads": 12');
    expect(m.logAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'llama', usage: { total: 10 } }),
    );
    expect(m.redact).toHaveBeenCalledWith('Relatório bruto', 'report');
    // Intent durável gravado antes da escrita, com id pré-gerado do relatório.
    expect(m.prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'PENDING', tenantId: 'org-a' }),
      }),
    );
    expect(m.prisma.report.create).toHaveBeenCalledWith({
      data: {
        id: expect.any(String),
        organizationId: 'org-a',
        brandId: 'geral',
        content: 'Relatório saneado',
        metrics,
      },
    });
  });

  it('persiste o conteúdo saneado, nunca o bruto do modelo', async () => {
    await request(buildApp()).post('/api/intelligence/report').send({ metrics });
    expect(m.prisma.report.create.mock.calls[0]?.[0].data.content).not.toBe('Relatório bruto');
  });

  it('rejeita corpo inválido (sem metrics) e brandId desconhecido sem chamar a IA', async () => {
    const app = buildApp();
    const noMetrics = await request(app).post('/api/intelligence/report').send({});
    const badBrand = await request(app)
      .post('/api/intelligence/report')
      .send({ metrics, brandId: 'outra' });

    expect(noMetrics.status).toBe(500);
    expect(badBrand.status).toBe(500);
    expect(m.invoke).not.toHaveBeenCalled();
    expect(m.prisma.report.create).not.toHaveBeenCalled();
  });

  it('falha do modelo é logada e propagada; nada é persistido', async () => {
    m.invoke.mockRejectedValue(new Error('llm timeout'));

    const res = await request(buildApp()).post('/api/intelligence/report').send({ metrics });

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('llm timeout');
    expect(m.logger.error).toHaveBeenCalled();
    expect(m.prisma.report.create).not.toHaveBeenCalled();
  });
});

describe('POST /report/stream', () => {
  it('emite eventos SSE delta e end e persiste com o tenant do usuário', async () => {
    m.streamText.mockImplementation(
      async (_p: string, _c: string, _t: number, _m: string, onChunk: (c: string) => void) => {
        onChunk('Olá ');
        onChunk('mundo');
        return 'Olá mundo';
      },
    );

    const res = await request(buildApp('org-z')).post('/api/intelligence/report/stream').send({
      metrics,
    });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: delta\ndata: {"delta":"Olá "}');
    expect(res.text).toContain('event: delta\ndata: {"delta":"mundo"}');
    expect(res.text).toContain('event: end');
    expect(res.text).toContain('"reportId":"rep-1"');
    expect(m.streamText.mock.calls[0]?.[0]).toContain('REGRAS-SISTEMA');
    expect(m.prisma.report.create).toHaveBeenCalledWith({
      data: {
        id: expect.any(String),
        organizationId: 'org-z',
        brandId: 'geral',
        content: 'Olá mundo',
        metrics,
      },
    });
  });

  it('erro após headers enviados vira evento SSE "error" (observável) e não persiste', async () => {
    // Os headers SSE saem no primeiro delta: a falha só vira evento `error` depois dele.
    m.streamText.mockImplementation(async (...args: unknown[]) => {
      (args[4] as (chunk: string) => void)('parcial');
      throw new Error('stream quebrou');
    });

    const res = await request(buildApp()).post('/api/intelligence/report/stream').send({ metrics });

    expect(res.text).toContain('event: error\ndata: "stream quebrou"');
    expect(m.prisma.report.create).not.toHaveBeenCalled();
    expect(m.logger.error).toHaveBeenCalled();
  });

  it('erro de persistência após o streaming também é sinalizado via evento error', async () => {
    // Streaming real emite os deltas antes de resolver (é o que abre os headers SSE).
    m.streamText.mockImplementation(async (...args: unknown[]) => {
      (args[4] as (chunk: string) => void)('texto');
      return 'texto';
    });
    m.prisma.report.create.mockRejectedValue(new Error('insert falhou'));

    const res = await request(buildApp()).post('/api/intelligence/report/stream').send({ metrics });

    expect(res.text).toContain('event: error');
    expect(res.text).toContain('insert falhou');
    expect(res.text).not.toContain('event: end');
  });

  it('falha ANTES do primeiro delta responde JSON com o status do erro (sem SSE)', async () => {
    m.streamText.mockRejectedValue(
      Object.assign(new Error('Nenhum motor de IA configurado'), { statusCode: 409 }),
    );

    const res = await request(buildApp()).post('/api/intelligence/report/stream').send({ metrics });

    expect(res.status).toBe(409);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.text).not.toContain('event: error');
    expect(m.prisma.report.create).not.toHaveBeenCalled();
  });

  it('corpo inválido é rejeitado antes de abrir o stream', async () => {
    const res = await request(buildApp()).post('/api/intelligence/report/stream').send({});
    expect(res.status).toBe(500);
    expect(m.streamText).not.toHaveBeenCalled();
  });
});
