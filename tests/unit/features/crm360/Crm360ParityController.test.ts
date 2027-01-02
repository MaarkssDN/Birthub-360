/**
 * N81 — rotas backend da paridade mobile (20 Ciro, continuação 82 Davi).
 * Prova: tenant só da sessão (payload/query/header ignorados), fail-closed
 * sem tenant, cross-tenant = 404 genérico, indisponível honesto tipado nas
 * capacidades sem serviço real (health-score, inbox) e cursor/limit reais.
 * C45 (20 Ciro sobre o núcleo do 22 Hugo): corpo único pt-BR, 503 preserva
 * CAPABILITY_UNAVAILABLE + capability, 401/404/400 genéricos sem ecoar
 * tenant/leadId/query/segredo, retryable pela natureza da indisponibilidade.
 */
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  Crm360ParityController,
  type Crm360ParityDeps,
} from '@/features/crm360/presentation/Crm360ParityController';

vi.mock('@/lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const ORG = 'org-sessao';
const OTHER_ORG = 'org-payload';

function makeRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    getHeader(name: string) {
      return this.headers[name.toLowerCase()];
    },
  };
  return res as typeof res & Response;
}

function makeReq(overrides: Record<string, unknown> = {}): Request {
  return {
    user: { id: 'user-1', organizationId: ORG, role: 'GESTOR' },
    params: {},
    query: {},
    body: {},
    headers: {},
    ...overrides,
  } as unknown as Request;
}

const LEAD = {
  id: 'lead-1',
  organizationId: ORG,
  timeline: [
    { id: 'evt-3', type: 'activity' },
    { id: 'evt-2', type: 'movement' },
    { id: 'evt-1', type: 'creation' },
  ],
  timelineTruncated: false,
};

function makeDeps(overrides: Partial<Crm360ParityDeps> = {}): Crm360ParityDeps {
  return {
    leads: {
      findLeadById: vi.fn(async (organizationId: string, leadId: string) =>
        organizationId === ORG && leadId === 'lead-1' ? LEAD : null,
      ),
    },
    board: {
      getBoardLeads: vi.fn(async () => ({ stages: [{ id: 's1' }], leads: [{ id: 'lead-1' }] })),
    },
    activities: {
      findActivitiesPaginated: vi.fn(async (_org: string, _date?: string, page = 1, limit = 50) => ({
        data: [{ id: `act-p${page}` }],
        meta: { total: 3, page, limit, totalPages: 3 },
      })),
    },
    ...overrides,
  };
}

describe('Crm360ParityController — tenancy fail-closed (§26)', () => {
  it('sem tenant na sessão: 401 tipado e nenhum serviço é chamado', async () => {
    const deps = makeDeps();
    const controller = new Crm360ParityController(() => deps);
    const res = makeRes();
    await controller.getLeadDetail(
      makeReq({ user: { id: 'user-1' }, params: { leadId: 'lead-1' } }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED', retryable: false, status: 401 });
    expect(deps.leads?.findLeadById).not.toHaveBeenCalled();
  });

  it('tenant do payload/query/header é ignorado: serviço recebe só o da sessão', async () => {
    const deps = makeDeps();
    const controller = new Crm360ParityController(() => deps);
    const res = makeRes();
    await controller.getLeadDetail(
      makeReq({
        params: { leadId: 'lead-1' },
        query: { tenantId: OTHER_ORG, organizationId: OTHER_ORG },
        body: { tenantId: OTHER_ORG },
        headers: { 'x-tenant-id': OTHER_ORG },
      }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(200);
    expect(deps.leads?.findLeadById).toHaveBeenCalledWith(ORG, 'lead-1');
  });

  it('lead de outro tenant (serviço devolve null): 404 genérico, sem vazar existência', async () => {
    const deps = makeDeps();
    const controller = new Crm360ParityController(() => deps);
    const res = makeRes();
    await controller.getLeadDetail(makeReq({ params: { leadId: 'lead-alheio' } }), res, vi.fn());
    expect(res.statusCode).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', retryable: false, status: 404 });
  });

  it('porta não registrada: 503 indisponível tipado, nunca sucesso fabricado', async () => {
    const controller = new Crm360ParityController(() => ({}));
    const res = makeRes();
    await controller.getDealsPipeline(makeReq(), res, vi.fn());
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({
      success: false,
      code: 'CAPABILITY_UNAVAILABLE',
      capability: 'dealsPipeline',
      retryable: true,
      status: 503,
    });
  });
});

describe('Crm360ParityController — capacidades com serviço real', () => {
  it('leadTimeline: cursor/limit recortam a lista real e emitem nextCursor', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getLeadTimeline(
      makeReq({ params: { leadId: 'lead-1' }, query: { limit: '2' } }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      data: {
        items: [{ id: 'evt-3' }, { id: 'evt-2' }],
        nextCursor: 'evt-2',
        truncated: true,
        sourceLimitReached: false,
      },
    });

    const res2 = makeRes();
    await controller.getLeadTimeline(
      makeReq({ params: { leadId: 'lead-1' }, query: { cursor: 'evt-2', limit: '2' } }),
      res2,
      vi.fn(),
    );
    expect(res2.body).toMatchObject({
      data: { items: [{ id: 'evt-1' }], nextCursor: null, truncated: false },
    });
  });

  it('leadTimeline: cursor desconhecido e limit inválido são 400, não página silenciosa', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getLeadTimeline(
      makeReq({ params: { leadId: 'lead-1' }, query: { cursor: 'evt-x' } }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(400);
    const res2 = makeRes();
    await controller.getLeadTimeline(
      makeReq({ params: { leadId: 'lead-1' }, query: { limit: '2abc' } }),
      res2,
      vi.fn(),
    );
    expect(res2.statusCode).toBe(400);
  });

  it('dealsPipeline: repassa funnel/pipelineId validados ao board real', async () => {
    const deps = makeDeps();
    const controller = new Crm360ParityController(() => deps);
    const res = makeRes();
    await controller.getDealsPipeline(
      makeReq({ query: { funnel: 'vendas', pipelineId: 'pipe-1' } }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(200);
    expect(deps.board?.getBoardLeads).toHaveBeenCalledWith(ORG, 'vendas', 'pipe-1');
  });

  it('activitiesFeed: cursor é a página opaca emitida; cursor estranho é 400', async () => {
    const deps = makeDeps();
    const controller = new Crm360ParityController(() => deps);
    const res = makeRes();
    await controller.getActivitiesFeed(makeReq({ query: { limit: '10' } }), res, vi.fn());
    expect(res.body).toMatchObject({
      success: true,
      data: { items: [{ id: 'act-p1' }], nextCursor: '2' },
    });
    expect(deps.activities?.findActivitiesPaginated).toHaveBeenCalledWith(ORG, undefined, 1, 10);

    const res2 = makeRes();
    await controller.getActivitiesFeed(makeReq({ query: { cursor: 'abc' } }), res2, vi.fn());
    expect(res2.statusCode).toBe(400);
  });
});

describe('Crm360ParityController — indisponível honesto (§25)', () => {
  it('health-score: lead do tenant existe, mas sem serviço real → 503 tipado sem score', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getCustomerHealthScore(
      makeReq({ params: { leadId: 'lead-1' } }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({
      success: false,
      code: 'CAPABILITY_UNAVAILABLE',
      capability: 'customerHealthScore',
      retryable: false,
      status: 503,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/score"\s*:\s*\d/);
  });

  it('health-score cross-tenant: 404 antes do indisponível (não vaza existência)', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getCustomerHealthScore(
      makeReq({ params: { leadId: 'lead-alheio' } }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(404);
  });

  it('inbox: 503 tipado sem conversas fabricadas; sem tenant → 401 antes', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getOmnichannelInbox(makeReq(), res, vi.fn());
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({
      success: false,
      code: 'CAPABILITY_UNAVAILABLE',
      capability: 'omnichannelInbox',
      retryable: false,
      status: 503,
    });

    const res2 = makeRes();
    await controller.getOmnichannelInbox(makeReq({ user: {} }), res2, vi.fn());
    expect(res2.statusCode).toBe(401);
  });
});

describe('Crm360ParityController — contrato de erro C45', () => {
  it('401 genérico: corpo único pt-BR sem ecoar tenant/query/segredo da requisição', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getLeadDetail(
      makeReq({
        user: { id: 'user-1' },
        params: { leadId: 'lead-secreto-1' },
        query: { tenantId: OTHER_ORG, token: 'segredo-query' },
        originalUrl: `/api/crm/leads/lead-secreto-1?tenantId=${OTHER_ORG}&token=segredo-query`,
        headers: { 'x-request-id': 'req-c45-1' },
      }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Autenticação necessária.',
      detail: 'Autenticação necessária.',
      title: 'Autenticação necessária.',
      status: 401,
      retryable: false,
      requestId: 'req-c45-1',
      instance: '/api/crm/leads/:leadId',
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('lead-secreto-1');
    expect(serialized).not.toContain(OTHER_ORG);
    expect(serialized).not.toContain('segredo-query');
    expect(serialized).not.toContain('?');
  });

  it('404 cross-tenant: genérico, instance sem leadId e sem query', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getLeadDetail(
      makeReq({
        params: { leadId: 'lead-alheio' },
        originalUrl: '/api/crm/leads/lead-alheio?cpf=00000000000',
      }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      code: 'NOT_FOUND',
      error: 'Lead não encontrado.',
      status: 404,
      retryable: false,
      instance: '/api/crm/leads/:leadId',
    });
    expect(JSON.stringify(res.body)).not.toContain('lead-alheio');
    expect(JSON.stringify(res.body)).not.toContain('00000000000');
    expect(JSON.stringify(res.body)).not.toContain(ORG);
  });

  it('400 de query: VALIDATION_ERROR não-retentável, sem ecoar o valor recebido', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getLeadTimeline(
      makeReq({
        params: { leadId: 'lead-1' },
        query: { cursor: 'cursor-secreto' },
        originalUrl: '/api/crm/leads/lead-1/timeline?cursor=cursor-secreto',
      }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      retryable: false,
      instance: '/api/crm/leads/:leadId/timeline',
    });
    expect(JSON.stringify(res.body)).not.toContain('cursor-secreto');
  });

  it('503 preserva CAPABILITY_UNAVAILABLE + capability no corpo único; problem+json quando pedido', async () => {
    const controller = new Crm360ParityController(() => makeDeps());
    const res = makeRes();
    await controller.getOmnichannelInbox(
      makeReq({
        originalUrl: `/api/crm/inbox?tenantId=${OTHER_ORG}`,
        headers: { accept: 'application/problem+json' },
      }),
      res,
      vi.fn(),
    );
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({
      success: false,
      code: 'CAPABILITY_UNAVAILABLE',
      capability: 'omnichannelInbox',
      status: 503,
      retryable: false,
      instance: '/api/crm/inbox',
      type: 'https://api.birthhub360.com/errors/capability-unavailable',
    });
    expect((res.body as { error: string }).error).toContain('Inbox omnichannel');
    expect(JSON.stringify(res.body)).not.toContain(OTHER_ORG);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('retryable: porta ausente (transitório) = true; sem serviço real (produto) = false', async () => {
    const semPorta = new Crm360ParityController(() => ({}));
    const res1 = makeRes();
    await semPorta.getActivitiesFeed(makeReq(), res1, vi.fn());
    expect(res1.body).toMatchObject({
      code: 'CAPABILITY_UNAVAILABLE',
      capability: 'activitiesFeed',
      retryable: true,
    });

    const controller = new Crm360ParityController(() => makeDeps());
    const res2 = makeRes();
    await controller.getCustomerHealthScore(
      makeReq({ params: { leadId: 'lead-1' } }),
      res2,
      vi.fn(),
    );
    expect(res2.body).toMatchObject({
      code: 'CAPABILITY_UNAVAILABLE',
      capability: 'customerHealthScore',
      retryable: false,
    });
  });
});
