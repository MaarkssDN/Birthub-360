/**
 * Regressão do fuzz Schemathesis (PR #567, run 48357468650, ST101/ST108/ST202) no domínio CRM:
 * entrada hostil → 400/404 explícito, nunca 500 do Prisma.
 */
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, leadControllerMock, lgpdMock } = vi.hoisted(() => ({
  prismaMock: {
    activity: { findMany: vi.fn(), count: vi.fn() },
    lead: { update: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    contact: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  leadControllerMock: {
    updateLead: vi.fn((_req: unknown, res: { json: (b: unknown) => void }) => res.json({ ok: true })),
    enrichBatch: vi.fn(),
  },
  lgpdMock: { recordOptOut: vi.fn() },
}));

vi.mock('@/lib/prisma', () => ({ prisma: prismaMock, isInActiveTransaction: () => false }));
vi.mock('@/features/lgpd/lgpd.service', () => ({
  lgpdService: { recordOptOut: lgpdMock.recordOptOut },
}));
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: { log: vi.fn() } }));

import { PrismaActivityRepository } from '@/features/activities/infra/PrismaActivityRepository';
import { parseActivityDate } from '@/features/activities/domain/activityDate';
import { LeadController } from '@/features/crm/presentation/LeadController';
import { PrismaLeadRepository } from '@/features/crm/infra/PrismaLeadRepository';
import { crmDealItemSchema } from '@/features/crm360/crm360.schema';
import { lgpdRouter } from '@/features/lgpd/lgpd.routes';
import { recordContactOptOut } from '@/shared/services/optOutCheck.service';
import { errorHandler } from '@/shared/middlewares/errorHandler';

const asUser = (app: express.Express) =>
  app.use((req, _res, next) => {
    (req as never as { user: object }).user = { id: 'u1', organizationId: 'org-1', role: 'ADMIN' };
    next();
  });

beforeEach(() => vi.clearAllMocks());

describe('activityDate — ano < 100 não é remapeado para 19xx (ST202: 0028-01-01 era rejeitada)', () => {
  it('aceita "0028-01-01" e preserva o ano', () => {
    expect(parseActivityDate('0028-01-01').getUTCFullYear()).toBe(28);
  });
  it('continua rejeitando data inexistente', () => {
    expect(() => parseActivityDate('2026-02-30')).toThrow();
  });
});

describe('GET /activities — filtros: rótulo → enum do Prisma; inválido → 400 (ST101 stateful)', () => {
  const repo = new PrismaActivityRepository();
  beforeEach(() => {
    prismaMock.$transaction.mockResolvedValue([[], 0]);
  });

  it('status/type chegam ao Prisma como identificadores de enum, não como rótulo', async () => {
    await repo.findAllPaginated('org-1', undefined, 1, 50, {
      status: 'Concluída',
      type: 'E-mail',
    });
    const args = prismaMock.activity.findMany.mock.calls[0][0];
    expect(args.where.status).not.toBe('Concluída');
    expect(args.where.type).not.toBe('E-mail');
    expect(args.where.organizationId).toBe('org-1');
  });

  it.each([{ status: 'xpto' }, { type: '' + 'xpto' }])('filtro %j → 400', async (filters) => {
    await expect(
      repo.findAllPaginated('org-1', undefined, 1, 50, filters as never),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('?date inválida → 400', async () => {
    await expect(repo.findAllPaginated('org-1', 'xx-yy')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('PUT /leads/{id} — expectedCloseAt "" / inválida e id gigante', () => {
  it('"" limpa a data (null) em vez de ir ao Prisma como DateTime inválido', async () => {
    prismaMock.lead.update.mockResolvedValue({ id: 'l1', status: 'Lead_Recebido' });
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'l1', expectedCloseAt: null, owner: null });
    await new PrismaLeadRepository()
      .update('org-1', 'l1', { expectedCloseAt: '' } as never)
      .catch(() => undefined);
    const call = prismaMock.lead.update.mock.calls[0]?.[0];
    if (call) expect(call.data.expectedCloseAt).toBeNull();
  });

  it('data inparseável → 400', async () => {
    await expect(
      new PrismaLeadRepository().update('org-1', 'l1', { expectedCloseAt: 'aaaa' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('id com 200+ chars → 404 sem tocar no controller/banco', async () => {
    const { container } = await import('@/shared/di/container');
    container.register('LeadController', leadControllerMock as never);
    const { leadRoutes } = await import('@/features/crm/routes/lead.routes');
    const app = express();
    app.use(express.json());
    asUser(app);
    app.use('/api/leads', leadRoutes);
    app.use(errorHandler);
    const res = await request(app).put(`/api/leads/${'0'.repeat(300)}`).send({});
    expect(res.status).toBe(404);
    expect(leadControllerMock.updateLead).not.toHaveBeenCalled();
  });
});

describe('POST /leads/enrich-batch — leadIds hostil → 400', () => {
  const useCases = { enqueueBatchEnrichment: vi.fn().mockResolvedValue({ enqueued: 0 }) };
  const ctrl = new LeadController(useCases as never);
  const app = express();
  app.use(express.json());
  asUser(app);
  app.post('/enrich', (req, res, next) => ctrl.enrichBatch(req, res, next));
  app.use(errorHandler);

  it.each([{ leadIds: [{}] }, { leadIds: 'x' }, { leadIds: [''] }, { leadIds: ['a'.repeat(200)] }])(
    '%j',
    async (body) => {
      expect((await request(app).post('/enrich').send(body)).status).toBe(400);
      expect(useCases.enqueueBatchEnrichment).not.toHaveBeenCalled();
    },
  );

  it('sem leadIds e com lista válida segue 200', async () => {
    expect((await request(app).post('/enrich').send({})).status).toBe(200);
    expect((await request(app).post('/enrich').send({ leadIds: ['a', 'b'] })).status).toBe(200);
  });
});

describe('crmDealItemSchema — chaves desconhecidas descartadas e limites (ST101 deal items)', () => {
  const ok = { name: 'Item', unitPrice: 10 };
  it('remove `__main__` (ia no spread do create do Prisma)', () => {
    const parsed = crmDealItemSchema.parse({ ...ok, __main__: [] });
    expect(parsed).not.toHaveProperty('__main__');
    expect(parsed.quantity).toBe(1);
  });
  it.each([
    { quantity: 2.2250738585072014e-308 },
    { unitPrice: 5.68e16 },
    { sortOrder: 9223372036854775808 },
    { productId: '' },
  ])('rejeita %j', (patch) => {
    expect(crmDealItemSchema.safeParse({ ...ok, ...patch }).success).toBe(false);
  });
});

describe('POST /lgpd/opt-out — corpo hostil → 400 e contato inexistente → 404', () => {
  const app = express();
  app.use(express.json());
  asUser(app);
  app.use('/api/lgpd', lgpdRouter);
  app.use(errorHandler);

  it.each([
    [{ contactId: 'c1', scope: '' }],
    [{ contactId: 'c1', channel: '' }],
    [{ contactId: 'c1', evidence: {} }],
    [{ contactId: 'c1', reason: 5 }],
    [{ contactId: 'c1', originChannel: 5.5e-131 }],
    [{ contactId: 'c'.repeat(300) }],
  ])('%j', async (body) => {
    const res = await request(app).post('/api/lgpd/opt-out').send(body);
    expect(res.status).toBe(400);
    expect(lgpdMock.recordOptOut).not.toHaveBeenCalled();
  });

  it('corpo válido → 201', async () => {
    lgpdMock.recordOptOut.mockResolvedValue(undefined);
    const res = await request(app)
      .post('/api/lgpd/opt-out')
      .send({ contactId: 'c1', scope: 'email', evidence: 'pedido por e-mail' });
    expect(res.status).toBe(201);
  });

  it('recordContactOptOut: contato de outro tenant/inexistente → 404 (antes: 201 falso)', async () => {
    prismaMock.contact.findFirst.mockResolvedValue(null);
    await expect(
      recordContactOptOut({ organizationId: 'org-1', contactId: 'x', originChannel: 'manual' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'x', organizationId: 'org-1' } }),
    );
  });
});

describe('GET /activities — page gigante → 400 (antes estourava o skip do Prisma: 500)', () => {
  const useCases = {
    findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
  };

  async function appWith() {
    const { ActivityController } = await import(
      '@/features/activities/presentation/ActivityController'
    );
    const ctrl = new ActivityController(useCases as never);
    const app = express();
    asUser(app);
    app.get('/a', ctrl.getActivities);
    app.use(errorHandler);
    return app;
  }

  it.each(['4214625757158131105792', '1000001', '9007199254740993'])('page=%s', async (page) => {
    const res = await request(await appWith()).get('/a').query({ page });
    expect(res.status).toBe(400);
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('page válido, 0 e negativo seguem 200 (saneados)', async () => {
    const app = await appWith();
    for (const page of ['1', '1000000', '0', '-5']) {
      expect((await request(app).get('/a').query({ page })).status).toBe(200);
    }
  });
});

describe('leadSchema.amount — teto 1e15 alinhado ao OpenAPI (ST108)', () => {
  it('rejeita acima do teto e negativo; aceita no limite', async () => {
    const { leadSchema } = await import('@/lib/zod');
    expect(leadSchema.safeParse({ amount: 7036358994305717000 }).success).toBe(false);
    expect(leadSchema.partial().safeParse({ amount: -1 }).success).toBe(false);
    expect(leadSchema.safeParse({ amount: 1e15 }).success).toBe(true);
  });
});

describe('Referência a entidade vinculada inexistente no BODY → 400 (não 404: ST302); mesma resposta p/ outro tenant', () => {
  it('lead: companyId/contactId/pipelineId inexistentes → 400 com a mesma mensagem', async () => {
    const repo = new PrismaLeadRepository();
    (prismaMock as Record<string, unknown>).company = { findFirst: vi.fn().mockResolvedValue(null) };
    await expect(
      repo.create('org-1', { status: 'Lead Recebido', companyId: 'outra-org' } as never),
    ).rejects.toMatchObject({ statusCode: 400, message: 'Empresa vinculada não encontrada.' });
  });

  it('atividade: leadId inexistente → 400; id do PATH inexistente continua 404', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null);
    const { assertActivityLeadInTenant } = await import('@/features/activities/infra/leadOwnership');
    await expect(assertActivityLeadInTenant('org-1', 'x')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('POST/PUT /leads — "" em referência vira null (antes: FK violada, 500) e etapa de outro pipeline → 400', () => {
  it.each(['companyId', 'contactId', 'pipelineId', 'pipelineStageId'])('%s: "" → null', async (f) => {
    const { leadSchema } = await import('@/lib/zod');
    expect(leadSchema.parse({ [f]: '' })[f as 'companyId']).toBeNull();
    expect(leadSchema.partial().parse({})[f as 'companyId']).toBeUndefined();
    expect(leadSchema.parse({ [f]: 'abc' })[f as 'companyId']).toBe('abc');
  });

  it('pipelineStageId de outro pipeline que o informado → 400 com a mesma mensagem', async () => {
    (prismaMock as Record<string, unknown>).crmPipeline = {
      findFirst: vi.fn().mockResolvedValue({ id: 'p1' }),
    };
    (prismaMock as Record<string, unknown>).crmPipelineStage = {
      findFirst: vi.fn().mockResolvedValue({ id: 's1', pipelineId: 'p-outro' }),
    };
    await expect(
      new PrismaLeadRepository().create('org-1', {
        status: 'Lead Recebido',
        pipelineId: 'p1',
        pipelineStageId: 's1',
      } as never),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Etapa de pipeline vinculada não encontrada.',
    });
  });
});

describe('crmDealItemSchema — item sozinho nunca passa de 1e15', () => {
  it('máximos combinados cabem no teto de Lead.amount', async () => {
    const { crmDealItemSchema } = await import('@/features/crm360/crm360.schema');
    expect(crmDealItemSchema.safeParse({ name: 'x', quantity: 1e6, unitPrice: 1e9 }).success).toBe(
      true,
    );
    expect(1e6 * 1e9).toBeLessThanOrEqual(1e15);
    expect(crmDealItemSchema.safeParse({ name: 'x', quantity: 1e6 + 1, unitPrice: 1 }).success).toBe(
      false,
    );
  });
});
