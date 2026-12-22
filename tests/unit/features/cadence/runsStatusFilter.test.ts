import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * FIX-CADENCIAS-17 — GET /api/cadence/runs não pode ignorar o filtro de
 * status em silêncio: parâmetro repetido (?status=Active&status=Paused)
 * chega como array e antes devolvia TODOS os runs; `?status=,,` idem. A
 * casing lowercase que a própria API devolve (`active`) também não pode
 * virar 400.
 */
const mockPrisma = {
  lead: { findFirst: vi.fn() },
  cadenceSequence: { findMany: vi.fn(), create: vi.fn() },
};
vi.mock('../../../../src/lib/prisma.js', () => ({ prisma: mockPrisma }));

vi.mock('../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../../../src/shared/services/optOutService.js', () => ({ recordOptOut: vi.fn() }));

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
  prismaOptOutRepository: { list: vi.fn(), create: vi.fn(), findMatches: vi.fn() },
}));

const listByOrganization = vi.fn();
vi.mock('../../../../src/features/cadence/infra/PrismaCadenceRunRepository.js', () => ({
  prismaCadenceRunRepository: { listByOrganization, findById: vi.fn(), save: vi.fn() },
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

describe('GET /api/cadence/runs — filtro de status sem silêncio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listByOrganization.mockResolvedValue([]);
  });

  it('parâmetro repetido filtra pelos dois status, não devolve todos', async () => {
    const res = await request(buildApp()).get('/api/cadence/runs?status=Active&status=Paused');

    expect(res.status).toBe(200);
    expect(listByOrganization).toHaveBeenCalledWith('org-1', { status: ['active', 'paused'] });
  });

  it('só separadores (?status=,,) → 400 e nenhuma listagem', async () => {
    const res = await request(buildApp()).get('/api/cadence/runs?status=,,');

    expect(res.status).toBe(400);
    expect(listByOrganization).not.toHaveBeenCalled();
  });

  it('casing lowercase devolvida pela API (active) é aceita', async () => {
    const res = await request(buildApp()).get('/api/cadence/runs?status=active,paused');

    expect(res.status).toBe(200);
    expect(listByOrganization).toHaveBeenCalledWith('org-1', { status: ['active', 'paused'] });
  });

  it('sem status continua listando sem filtro', async () => {
    const res = await request(buildApp()).get('/api/cadence/runs');

    expect(res.status).toBe(200);
    expect(listByOrganization).toHaveBeenCalledWith('org-1', undefined);
  });
});
