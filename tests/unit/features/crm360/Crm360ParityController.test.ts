/**
 * N81 — rotas backend da paridade mobile (20 Ciro, continuação 82 Davi).
 * Prova: tenant só da sessão (payload/query/header ignorados), fail-closed
 * sem tenant, cross-tenant = 404 genérico, indisponível honesto tipado nas
 * capacidades sem serviço real (health-score, inbox) e cursor/limit reais.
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
    expect(res.body).toMatchObject({ success: false, code: 'TENANT_NOT_IDENTIFIED' });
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
    expect(res.body).toMatchObject({ success: false, code: 'LEAD_NOT_FOUND' });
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
    });

    const res2 = makeRes();
    await controller.getOmnichannelInbox(makeReq({ user: {} }), res2, vi.fn());
    expect(res2.statusCode).toBe(401);
  });
});
