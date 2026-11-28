/**
 * Cobertura do PR #549 para report.routes.ts (45/52 linhas descobertas):
 * GET /report/latest, GET /report/daily-summaries, POST /report (invoke +
 * persistência) e POST /report/stream (SSE + persistência + erro após headers).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const mocks = vi.hoisted(() => ({
  reportFindFirst: vi.fn(),
  reportFindMany: vi.fn(),
  reportCreate: vi.fn(),
  modelInvoke: vi.fn(),
  logAiUsage: vi.fn(),
  streamText: vi.fn(),
  redactAndTrackPiiLeak: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    report: {
      findFirst: (...a: unknown[]) => mocks.reportFindFirst(...a),
      findMany: (...a: unknown[]) => mocks.reportFindMany(...a),
      create: (...a: unknown[]) => mocks.reportCreate(...a),
    },
  },
}));

vi.mock('@/lib/ai/gateway', () => ({
  getAiModel: () => ({ invoke: (...a: unknown[]) => mocks.modelInvoke(...a) }),
  logAiUsage: (...a: unknown[]) => mocks.logAiUsage(...a),
}));

vi.mock('@/features/intelligence/services/studio/shared', () => ({
  SYSTEM_RULES: 'REGRAS',
  streamText: (...a: unknown[]) => mocks.streamText(...a),
}));

vi.mock('@/features/intelligence/services/guardrails.service', () => ({
  redactAndTrackPiiLeak: (...a: unknown[]) => mocks.redactAndTrackPiiLeak(...a),
}));

import { reportRoutes } from '@/features/intelligence/routes/report.routes';
import { errorHandler } from '@/shared/middlewares/errorHandler';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string; organizationId: string; role: string } }).user = {
      id: 'test-user',
      organizationId: 'test-org-id',
      role: 'ADMIN',
    };
    next();
  });
  app.use('/api/intelligence', reportRoutes);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.reportFindFirst.mockResolvedValue(null);
  mocks.reportFindMany.mockResolvedValue([]);
  mocks.redactAndTrackPiiLeak.mockImplementation(async (c: string) => c);
  mocks.modelInvoke.mockResolvedValue({
    content: 'Relatório gerado',
    response_metadata: { model: 'local-llama3-fast', tokenUsage: { totalTokens: 10 } },
  });
  mocks.reportCreate.mockResolvedValue({
    id: 'rep-1',
    content: 'Relatório gerado',
    createdAt: new Date('2026-11-28T00:00:00Z'),
  });
});

describe('GET /api/intelligence/report/latest', () => {
  it('filtra por source ON_DEMAND e devolve o último relatório', async () => {
    mocks.reportFindFirst.mockResolvedValue({ id: 'rep-9', content: 'último' });
    const res = await request(buildApp()).get('/api/intelligence/report/latest');
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe('rep-9');
    expect(mocks.reportFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'test-org-id', source: 'ON_DEMAND' },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });
});

describe('GET /api/intelligence/report/daily-summaries', () => {
  it('lista até 14 resumos DAILY_AUTO da organização', async () => {
    mocks.reportFindMany.mockResolvedValue([{ id: 'd1', content: 'resumo' }]);
    const res = await request(buildApp()).get('/api/intelligence/report/daily-summaries');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(mocks.reportFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'test-org-id', source: 'DAILY_AUTO' },
        take: 14,
        orderBy: { createdAt: 'desc' },
      }),
    );
  });
});

describe('POST /api/intelligence/report', () => {
  const body = { metrics: { leads: 10, deals: 3 }, brandId: 'geral' };

  it('invoca o modelo, sanitiza PII e persiste o relatório', async () => {
    const res = await request(buildApp()).post('/api/intelligence/report').send(body);
    expect(res.status).toBe(200);
    expect(res.body.reportId).toBe('rep-1');
    expect(res.body.result).toBe('Relatório gerado');
    expect(mocks.redactAndTrackPiiLeak).toHaveBeenCalledWith('Relatório gerado', 'report');
    expect(mocks.reportCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'test-org-id',
        brandId: 'geral',
        content: 'Relatório gerado',
      }),
    });
    expect(mocks.logAiUsage).toHaveBeenCalled();
  });

  it('rejeita payload sem metrics com 400', async () => {
    const res = await request(buildApp()).post('/api/intelligence/report').send({});
    expect(res.status).toBe(400);
    expect(mocks.modelInvoke).not.toHaveBeenCalled();
  });
});

describe('POST /api/intelligence/report/stream', () => {
  const body = { metrics: { leads: 5 }, brandId: 'geral' };

  it('transmite deltas SSE, persiste e encerra com reportId', async () => {
    mocks.streamText.mockImplementation(
      async (_p: string, _c: string, _t: number, _m: string, onDelta: (c: string) => void) => {
        onDelta('parte1 ');
        onDelta('parte2');
        return 'parte1 parte2';
      },
    );
    mocks.reportCreate.mockResolvedValue({
      id: 'rep-stream',
      content: 'parte1 parte2',
      createdAt: new Date('2026-11-28T00:00:00Z'),
    });

    const res = await request(buildApp()).post('/api/intelligence/report/stream').send(body);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: delta');
    expect(res.text).toContain('parte1');
    expect(res.text).toContain('event: end');
    expect(res.text).toContain('rep-stream');
    expect(mocks.reportCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'test-org-id',
        content: 'parte1 parte2',
      }),
    });
  });

  it('erro após headers enviados emite evento error no stream', async () => {
    mocks.streamText.mockRejectedValue(new Error('stream quebrou'));
    const res = await request(buildApp()).post('/api/intelligence/report/stream').send(body);
    expect(res.status).toBe(200);
    expect(res.text).toContain('event: error');
    expect(res.text).toContain('stream quebrou');
  });
});
