import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * ST101 (Schemathesis, PR #1414) — id de run malformado (fuzz Unicode/`:`/espaço)
 * em pause/resume/stop chegava à trava Redis, que lança Error genérico
 * fail-closed e virava 500 retryable. Id de cliente malformado é o mesmo 404
 * documentado de id válido inexistente/cross-tenant, antes da trava.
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

const acquire = vi.fn(async () => ({ acquired: true, release: vi.fn(async () => {}) }));
vi.mock('../../../../src/features/cadence/infra/RedisCadenceRunLock.js', () => ({
  redisCadenceRunLock: { acquire },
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

describe('POST /api/cadence/runs/:id/{pause,resume,stop} — id malformado (ST101)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    acquire.mockResolvedValue({ acquired: true, release: vi.fn(async () => {}) });
    findById.mockResolvedValue(null);
  });

  for (const action of ['pause', 'resume', 'stop']) {
    it(`${action}: id Unicode malformado → 404, trava não adquirida, sem 500`, async () => {
      const res = await request(buildApp())
        .post(`/api/cadence/runs/${encodeURIComponent('rún-☃:1')}/${action}`)
        .send({});

      expect(res.status).toBe(404);
      expect(acquire).not.toHaveBeenCalled();
      expect(findById).not.toHaveBeenCalled();
    });
  }

  it('id com espaço → 404 antes da trava', async () => {
    const res = await request(buildApp())
      .post(`/api/cadence/runs/${encodeURIComponent('run 1')}/pause`)
      .send({});

    expect(res.status).toBe(404);
    expect(acquire).not.toHaveBeenCalled();
  });

  it('id válido gigante (10k) → 404 antes da trava, sem cap não passava', async () => {
    const res = await request(buildApp())
      .post(`/api/cadence/runs/${'a'.repeat(10_000)}/pause`)
      .send({});

    expect(res.status).toBe(404);
    expect(acquire).not.toHaveBeenCalled();
    expect(findById).not.toHaveBeenCalled();
  });

  it('fronteira do teto: 129 chars → 404 antes da trava; 128 passa da validação', async () => {
    const acima = await request(buildApp())
      .post(`/api/cadence/runs/${'a'.repeat(129)}/pause`)
      .send({});
    expect(acima.status).toBe(404);
    expect(acquire).not.toHaveBeenCalled();

    const noTeto = await request(buildApp())
      .post(`/api/cadence/runs/${'a'.repeat(128)}/pause`)
      .send({});
    expect(noTeto.status).toBe(404);
    expect(acquire).toHaveBeenCalledTimes(1);
  });

  for (const action of ['resume', 'stop']) {
    it(`${action}: fronteira do teto — 128 passa da validação; 129 → 404 antes da trava`, async () => {
      const noTeto = await request(buildApp())
        .post(`/api/cadence/runs/${'a'.repeat(128)}/${action}`)
        .send({});
      expect(noTeto.status).toBe(404);
      expect(acquire).toHaveBeenCalledTimes(1);
      expect(findById).toHaveBeenCalledWith('org-1', 'a'.repeat(128));

      vi.clearAllMocks();
      acquire.mockResolvedValue({ acquired: true, release: vi.fn(async () => {}) });
      findById.mockResolvedValue(null);

      const acima = await request(buildApp())
        .post(`/api/cadence/runs/${'a'.repeat(129)}/${action}`)
        .send({});
      expect(acima.status).toBe(404);
      expect(acquire).not.toHaveBeenCalled();
      expect(findById).not.toHaveBeenCalled();
    });
  }

  it('id válido inexistente → 404 (regressão), com trava adquirida', async () => {
    const res = await request(buildApp()).post('/api/cadence/runs/run-inexistente/pause').send({});

    expect(res.status).toBe(404);
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(findById).toHaveBeenCalledWith('org-1', 'run-inexistente');
  });
});
