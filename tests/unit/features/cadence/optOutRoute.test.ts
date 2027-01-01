import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-CADENCIAS-11 — POST /api/cadence/opt-outs não pode responder 201 sem
 * registrar nada: sem identificador (ou com telefone implausível como único
 * dado) o recordOptOut devolve null e nada é bloqueado; leadId de outro tenant
 * também não pode virar registro neste tenant.
 */
const mockPrisma = {
  lead: { findFirst: vi.fn() },
  cadenceSequence: { findMany: vi.fn(), create: vi.fn() },
};
vi.mock('../../../../src/lib/prisma.js', () => ({ prisma: mockPrisma }));

vi.mock('../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

const recordOptOut = vi.fn();
vi.mock('../../../../src/shared/services/optOutService.js', () => ({ recordOptOut }));

const recordContactOptOut = vi.fn();
vi.mock('../../../../src/shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: vi.fn(),
  recordContactOptOut,
}));

// errorHandler importa o client Prisma gerado só para instanceof — sem banco aqui.
vi.mock('@prisma/client', () => ({
  Prisma: {
    PrismaClientKnownRequestError: class extends Error {},
    PrismaClientUnknownRequestError: class extends Error {},
  },
}));

vi.mock('../../../../src/shared/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: { list: vi.fn(), create: vi.fn(), findMatches: vi.fn() },
}));

const { cadenceRoutes } = await import('../../../../src/features/cadence/cadence.routes.js');
const { errorHandler } = await import('../../../../src/shared/middlewares/errorHandler.js');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { id: 'usr-1', organizationId: 'org-1', role: 'ADMIN' };
    next();
  });
  app.use('/api/cadence', cadenceRoutes);
  app.use(errorHandler);
  return app;
}

describe('POST /api/cadence/opt-outs — sem sucesso falso', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sem nenhum identificador → 400 e nada registrado', async () => {
    const res = await request(buildApp()).post('/api/cadence/opt-outs').send({ scope: 'global' });

    expect(res.status).toBe(400);
    expect(recordOptOut).not.toHaveBeenCalled();
    expect(recordContactOptOut).not.toHaveBeenCalled();
  });

  it('identificadores só com espaços → 400 e nada registrado', async () => {
    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({ leadId: '   ', phone: '  ' });

    expect(res.status).toBe(400);
    expect(recordOptOut).not.toHaveBeenCalled();
  });

  it('telefone implausível como único dado (recordOptOut null) → 400 honesto', async () => {
    recordOptOut.mockResolvedValue(null);

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({ phone: '123' });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('não registrado');
  });

  it('leadId inexistente/de outro tenant → 404 e nada registrado', async () => {
    mockPrisma.lead.findFirst.mockResolvedValue(null);

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({ leadId: 'lead-de-outra-org' });

    expect(res.status).toBe(404);
    expect(mockPrisma.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-de-outra-org', organizationId: 'org-1' },
      select: { id: true },
    });
    expect(recordOptOut).not.toHaveBeenCalled();
  });

  it('leadId do tenant → 201 com registro criado', async () => {
    mockPrisma.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    recordOptOut.mockResolvedValue({ id: 'opt-1' });

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({ leadId: 'lead-1', scope: 'whatsapp' });

    expect(res.status).toBe(201);
    expect(recordOptOut).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: 'org-1',
        scope: 'whatsapp',
        subject: { leadId: 'lead-1', email: null, phoneE164: null },
      }),
    );
  });

  it('email válido sem lead → 201 sem consultar lead', async () => {
    recordOptOut.mockResolvedValue({ id: 'opt-2' });

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({ email: 'Pessoa@Exemplo.com' });

    expect(res.status).toBe(201);
    expect(mockPrisma.lead.findFirst).not.toHaveBeenCalled();
  });

  it('FIX-CADENCIAS-45: lead/escopo/origem copiados casam a forma limpa', async () => {
    mockPrisma.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    recordOptOut.mockResolvedValue({ id: 'opt-copy-1' });

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({
        leadId: 'ｌｅａｄ-１\u200b',
        scope: 'ＷＨＡＴＳＡＰＰ\ufeff',
        originChannel: 'ＩＭＰＯＲＴ',
        reason: '\u200b',
        evidence: '\ufeff',
      });

    expect(res.status).toBe(201);
    expect(mockPrisma.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      select: { id: true },
    });
    expect(recordOptOut).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        organizationId: 'org-1',
        scope: 'whatsapp',
        subject: { leadId: 'lead-1', email: null, phoneE164: null },
        originChannel: 'import',
        reason: null,
        evidence: null,
        requestedBy: 'usr-1',
      }),
    );
  });

  it('FIX-CADENCIAS-45: e-mail/telefone copiados registram na forma limpa', async () => {
    recordOptOut.mockResolvedValue({ id: 'opt-copy-2' });

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({
        scope: 'ＥＭＡＩＬ',
        email: 'Ｐｅｓｓｏａ＠Ｅｘｅｍｐｌｏ．ｃｏｍ\u200b',
        phone: '＋５５ １１ ９８７６５-４３２１',
      });

    expect(res.status).toBe(201);
    expect(recordOptOut).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        scope: 'email',
        subject: {
          leadId: null,
          email: 'pessoa@exemplo.com',
          phoneE164: '+55 11 98765-4321',
        },
      }),
    );
  });

  it('FIX-CADENCIAS-45: contato copiado e escopo só-invisível registram global limpo', async () => {
    recordContactOptOut.mockResolvedValue(undefined);

    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({
        contactId: 'ｃｏｎｔａｃｔ-１\u200b',
        scope: '\u200b',
        originChannel: '\ufeff',
        reason: '\u200b',
        evidence: 'ＰＡＲＡＲ\u200b',
      });

    expect(res.status).toBe(201);
    expect(recordContactOptOut).toHaveBeenCalledWith({
      organizationId: 'org-1',
      contactId: 'contact-1',
      channel: undefined,
      scope: 'global',
      originChannel: 'manual',
      reason: undefined,
      evidence: 'ＰＡＲＡＲ',
      actorUserId: 'usr-1',
    });
    expect(recordOptOut).not.toHaveBeenCalled();
  });

  it('FIX-CADENCIAS-45: identificadores só-invisíveis → 400 e nada registrado', async () => {
    const res = await request(buildApp())
      .post('/api/cadence/opt-outs')
      .send({ leadId: '\u200b', contactId: '\ufeff', email: '\u200d', phone: '\u00ad' });

    expect(res.status).toBe(400);
    expect(mockPrisma.lead.findFirst).not.toHaveBeenCalled();
    expect(recordOptOut).not.toHaveBeenCalled();
    expect(recordContactOptOut).not.toHaveBeenCalled();
  });
});
