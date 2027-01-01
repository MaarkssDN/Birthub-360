import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-CADENCIAS-18 — retomar run pausado cujo lead ganhou OUTRO run ativo
 * durante a pausa colide com o índice único parcial
 * `CadenceRun_leadId_active_unique` (P2002). Antes o erro de banco cru subia
 * como 500; o `POST /runs` já tratava a mesma colisão como 409 de negócio.
 */
const mockPrisma = {
  lead: { findFirst: vi.fn() },
  cadenceSequence: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
};
vi.mock('../../../../src/lib/prisma.js', () => ({ prisma: mockPrisma }));

vi.mock('../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../../../src/shared/services/optOutService.js', () => ({
  recordOptOut: vi.fn(),
  isOptedOut: vi.fn(async () => false),
}));

vi.mock('../../../../src/shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: vi.fn(),
  recordContactOptOut: vi.fn(),
}));

vi.mock('@prisma/client', () => ({
  Prisma: {
    PrismaClientKnownRequestError: class extends Error {},
    PrismaClientUnknownRequestError: class extends Error {},
  },
}));

vi.mock('../../../../src/shared/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: { list: vi.fn(), create: vi.fn(), findMatches: vi.fn(async () => []) },
}));

const findById = vi.fn();
const save = vi.fn();
vi.mock('../../../../src/features/cadence/infra/PrismaCadenceRunRepository.js', () => ({
  prismaCadenceRunRepository: { listByOrganization: vi.fn(), findById, save },
}));

vi.mock('../../../../src/features/cadence/infra/RedisCadenceRunLock.js', () => ({
  redisCadenceRunLock: {
    acquire: vi.fn(async () => ({ acquired: true, release: vi.fn(async () => {}) })),
  },
}));

vi.mock('../../../../src/features/cadence/infra/PrismaLeadSubjectResolver.js', () => ({
  prismaLeadSubjectResolver: {
    resolve: vi.fn(async () => ({ leadId: 'lead-1', email: null, phoneE164: null })),
  },
}));

vi.mock('../../../../src/features/cadence/infra/hasLeadReplied.js', () => ({
  hasLeadReplied: vi.fn(async () => false),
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

const pausedRun = {
  id: 'run-1',
  organizationId: 'org-1',
  leadId: 'lead-1',
  sequenceId: 'seq-1',
  status: 'paused',
  currentTouchOrder: 2,
  stopReason: null,
  startedAt: new Date('2026-12-17T10:00:00Z'),
  lastTouchAt: null,
  pausedAt: new Date('2026-12-17T11:00:00Z'),
  stoppedAt: null,
  createdBy: 'usr-1',
  attempts: [],
};

describe('POST /api/cadence/runs/:id/resume — colisão com run ativo do mesmo lead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findById.mockResolvedValue({ ...pausedRun });
    mockPrisma.cadenceSequence.findFirst.mockResolvedValue({
      id: 'seq-1',
      name: 'Seq',
      touches: [
        { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Olá' },
        { order: 2, channel: 'whatsapp', delayHoursFromPrevious: 24, templateRef: 'Oi' },
      ],
    });
    mockPrisma.lead.findFirst.mockResolvedValue({ contactId: null });
  });

  it('P2002 ao gravar a retomada → 409 honesto, nunca 500 cru', async () => {
    save.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));

    const res = await request(buildApp()).post('/api/cadence/runs/run-1/resume').send({});

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('outra cadência ativa');
  });

  it('sem colisão, retomada grava e devolve o run ativo', async () => {
    save.mockResolvedValue(undefined);

    const res = await request(buildApp()).post('/api/cadence/runs/run-1/resume').send({});

    expect(res.status).toBe(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].status).toBe('active');
  });

  it('erro de banco que não é P2002 continua propagando (sem mascarar)', async () => {
    save.mockRejectedValue(Object.assign(new Error('boom'), { code: 'P2025' }));

    const res = await request(buildApp()).post('/api/cadence/runs/run-1/resume').send({});

    expect(res.status).toBe(500);
  });
});
