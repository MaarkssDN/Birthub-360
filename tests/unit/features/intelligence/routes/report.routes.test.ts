import type { RequestHandler } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  invoke: vi.fn(),
  logAiUsage: vi.fn(),
  redact: vi.fn(),
  streamText: vi.fn(),
}));

vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: {
    report: { findFirst: mocks.findFirst, findMany: mocks.findMany, create: mocks.create },
  },
}));
vi.mock('../../../../../src/lib/logger.js', () => ({ logger: { error: vi.fn() } }));
vi.mock('../../../../../src/lib/ai/gateway.js', () => ({
  getAiModel: () => ({ invoke: mocks.invoke }),
  logAiUsage: mocks.logAiUsage,
}));
vi.mock('../../../../../src/features/intelligence/services/guardrails.service.js', () => ({
  redactAndTrackPiiLeak: mocks.redact,
}));
vi.mock('../../../../../src/features/intelligence/services/studio/shared.js', () => ({
  SYSTEM_RULES: 'Relatório executivo',
  streamText: mocks.streamText,
}));

import { reportRoutes } from '../../../../../src/features/intelligence/routes/report.routes.js';

const org = 'synthetic-org';
const createdAt = new Date('2026-12-01T12:00:00Z');
const report = { id: 'report-1', content: 'Resumo revisado', createdAt };
const body = { brandId: 'geral', metrics: { qualifiedLeads: 8 } };

function route(method: string, path: string): RequestHandler {
  const layers = reportRoutes.stack as {
    route?: { path: string; stack: { method: string; handle: RequestHandler }[] };
  }[];
  const handler = layers.find((layer) => layer.route?.path === path)?.route?.stack.at(-1);
  if (handler?.method !== method) throw new Error(`Rota ${method} ${path} não encontrada`);
  return handler.handle;
}

function exchange(headersSent = true) {
  const req = { user: { organizationId: org }, body };
  const res = {
    json: vi.fn(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    headersSent,
  };
  const next = vi.fn();
  return {
    res,
    next,
    run: (method: string, path: string) =>
      route(method, path)(
        req as unknown as Parameters<RequestHandler>[0],
        res as unknown as Parameters<RequestHandler>[1],
        next,
      ),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.create.mockResolvedValue(report);
});

describe('relatórios de inteligência comercial', () => {
  it('carrega apenas o último relatório sob demanda da organização', async () => {
    mocks.findFirst.mockResolvedValue(null);
    const { run, res, next } = exchange();
    await run('get', '/report/latest');
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { organizationId: org, source: 'ON_DEMAND' },
      orderBy: { createdAt: 'desc' },
    });
    expect(res.json).toHaveBeenCalledWith({ success: true, data: null });
    expect(next).not.toHaveBeenCalled();
  });

  it('limita o histórico diário à organização e aos 14 registros mais recentes', async () => {
    mocks.findMany.mockResolvedValue([report]);
    const { run, res } = exchange();
    await run('get', '/report/daily-summaries');
    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { organizationId: org, source: 'DAILY_AUTO' },
      orderBy: { createdAt: 'desc' },
      take: 14,
      select: { id: true, content: true, metrics: true, createdAt: true },
    });
    expect(res.json).toHaveBeenCalledWith({ success: true, data: [report] });
  });

  it.each([
    ['/report/latest', mocks.findFirst],
    ['/report/daily-summaries', mocks.findMany],
  ])('encaminha falha do repositório para o middleware em %s', async (path, query) => {
    const failure = new Error('falha sintética');
    query.mockRejectedValue(failure);
    const { run, res, next } = exchange();
    await run('get', path);
    expect(next).toHaveBeenCalledWith(failure);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('persiste somente o resultado revisado antes de responder ao cliente', async () => {
    mocks.invoke.mockResolvedValue({
      content: 'Rascunho do relatório',
      response_metadata: { model: 'test-model', tokenUsage: { totalTokens: 20 } },
    });
    mocks.redact.mockResolvedValue(report.content);
    const { run, res } = exchange();
    await run('post', '/report');
    expect(mocks.redact).toHaveBeenCalledWith('Rascunho do relatório', 'report');
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        organizationId: org,
        brandId: 'geral',
        content: report.content,
        metrics: body.metrics,
      },
    });
    expect(mocks.logAiUsage).toHaveBeenCalledOnce();
    expect(res.json).toHaveBeenCalledWith({
      result: report.content,
      reportId: report.id,
      createdAt,
    });
  });

  it('não grava relatório quando o modelo falha antes de gerar conteúdo', async () => {
    const failure = new Error('modelo indisponível no teste');
    mocks.invoke.mockRejectedValue(failure);
    const { run, res, next } = exchange();
    await run('post', '/report');
    expect(next).toHaveBeenCalledWith(failure);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it('encerra o stream com o identificador persistido do relatório', async () => {
    mocks.streamText.mockImplementation(async (...args) => {
      const callback = args[4] as (chunk: string) => void;
      callback('Resumo');
      return 'Resumo';
    });
    const { run, res, next } = exchange();
    await run('post', '/report/stream');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.write.mock.calls).toEqual([
      ['event: delta\ndata: {"delta":"Resumo"}\n\n'],
      [`event: end\ndata: ${JSON.stringify({ reportId: report.id, createdAt })}\n\n`],
    ]);
    expect(res.end).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });

  it('encerra com erro SSE quando a geração falha após iniciar a resposta', async () => {
    mocks.streamText.mockRejectedValue(new Error('indisponível no teste'));
    const { run, res, next } = exchange();
    await run('post', '/report/stream');
    expect(res.write).toHaveBeenCalledWith('event: error\ndata: "indisponível no teste"\n\n');
    expect(res.end).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('encaminha falha do stream quando a resposta ainda não foi iniciada', async () => {
    const failure = new Error('falha de preparação de teste');
    mocks.streamText.mockRejectedValue(failure);
    const { run, res, next } = exchange(false);
    await run('post', '/report/stream');
    expect(next).toHaveBeenCalledWith(failure);
    expect(res.end).not.toHaveBeenCalled();
  });

  it('falha ANTES do primeiro delta não envia headers SSE (vira HTTP JSON com o status do erro)', async () => {
    const failure = Object.assign(new Error('Nenhum motor de IA configurado'), { statusCode: 409 });
    mocks.streamText.mockRejectedValue(failure);
    const { run, res, next } = exchange(false);
    await run('post', '/report/stream');
    expect(res.setHeader).not.toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.flushHeaders).not.toHaveBeenCalled();
    expect(res.write).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(failure);
  });

  it('headers SSE saem no primeiro delta e só uma vez', async () => {
    mocks.streamText.mockImplementation(async (...args) => {
      const callback = args[4] as (chunk: string) => void;
      callback('A');
      callback('B');
      return 'AB';
    });
    const { run, res } = exchange();
    await run('post', '/report/stream');
    expect(res.flushHeaders).toHaveBeenCalledTimes(1);
    expect(res.setHeader.mock.calls.filter(([k]) => k === 'Content-Type')).toHaveLength(1);
  });
});
