/**
 * Regressão do fuzz Schemathesis (PR #567, ST101/ST202) nas operações de CRM: cada causa raiz que
 * virava HTTP 500 agora é rejeitada na borda (400/404/409) com o errorHandler real.
 */
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, promptServiceMock, aiMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    teamInvite: { create: vi.fn() },
  },
  promptServiceMock: {
    createPrompt: vi.fn(),
    listPrompts: vi.fn(),
    updatePromptVariables: vi.fn(),
  },
  aiMock: { getAiModel: vi.fn() },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
  isInActiveTransaction: () => false,
}));
vi.mock('@/features/intelligence/services/prompt.service', () => promptServiceMock);
vi.mock('@/lib/ai/gateway', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/gateway')>()),
  getAiModel: aiMock.getAiModel,
}));

import { activitySchema, companySchema, contactSchema, leadSchema } from '@/lib/zod';
import { TeamUseCases } from '@/features/team/application/TeamUseCases';
import { TeamController } from '@/features/team/presentation/TeamController';
import { createTeamMember, TeamServiceError } from '@/features/team/services/team.service';
import { SellerCoachingService } from '@/features/gamification/services/seller-coaching.service';
import { promptRoutes } from '@/features/intelligence/routes/prompt.routes';
import { AppError, errorHandler } from '@/shared/middlewares/errorHandler';

beforeEach(() => vi.clearAllMocks());

describe('leadSchema/contactSchema — data inválida deixa de chegar ao Prisma como Invalid Date', () => {
  it('rejeita expectedCloseAt/birthDate não parseáveis', () => {
    expect(leadSchema.safeParse({ expectedCloseAt: 'aaaaaaaa' }).success).toBe(false);
    expect(
      contactSchema.safeParse({ name: 'x', companyId: 'c', birthDate: 'nao-e-data' }).success,
    ).toBe(false);
  });

  it('aceita ISO, data simples, vazio e null', () => {
    for (const v of ['2026-12-31T10:00:00Z', '2026-12-31', '', null]) {
      expect(leadSchema.safeParse({ expectedCloseAt: v }).success).toBe(true);
    }
    expect(contactSchema.safeParse({ name: 'x', companyId: 'c', birthDate: '1990-05-01' }).success).toBe(
      true,
    );
  });
});

describe('POST /team — corpo ausente/mal tipado → 400 em vez de TypeError (500)', () => {
  it.each([
    [{}],
    [{ name: 'Ana' }],
    [{ name: 1, email: 'a@b.com', role: 'CLOSER' }],
    [{ name: 'Ana', email: {}, role: 'CLOSER' }],
  ])('createTeamMember(%j)', async (body) => {
    await expect(
      createTeamMember({ organizationId: 'org-1', ...(body as object) } as never),
    ).rejects.toMatchObject({ statusCode: 400, constructor: TeamServiceError });
  });
});

describe('POST /team/invite e PUT /team/:id/role — validação e erros de negócio com status correto', () => {
  const repo = {
    findByEmail: vi.fn(),
    findById: vi.fn(),
    createInvite: vi.fn(),
    countOwners: vi.fn(),
    updateRole: vi.fn(),
  };
  function buildApp() {
    const useCases = new TeamUseCases(repo as never);
    const ctrl = new TeamController(useCases);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as never as { user: object }).user = { id: 'u1', organizationId: 'org-1', role: 'ADMIN' };
      next();
    });
    app.post('/invite', (req, res, next) => ctrl.inviteMember(req, res, next));
    app.put('/:memberId/role', (req, res, next) => ctrl.updateRole(req, res, next));
    app.use(errorHandler);
    return app;
  }

  it('invite sem corpo → 400; email não-string → 400', async () => {
    expect((await request(buildApp()).post('/invite')).status).toBe(400);
    expect((await request(buildApp()).post('/invite').send({ email: {}, role: 'SDR' })).status).toBe(
      400,
    );
  });

  it('invite com papel desconhecido → 400, sem criar convite', async () => {
    const res = await request(buildApp()).post('/invite').send({ email: 'a@b.com', role: 'REI' });
    expect(res.status).toBe(400);
    expect(repo.createInvite).not.toHaveBeenCalled();
  });

  it('invite de quem já é membro → 409 (antes: 500)', async () => {
    repo.findByEmail.mockResolvedValue({ id: 'm1' });
    const res = await request(buildApp())
      .post('/invite')
      .send({ email: 'a@b.com', role: 'CLOSER' });
    expect(res.status).toBe(409);
  });

  it('role de membro inexistente → 404; papel não-string → 400; rebaixar único OWNER → 409', async () => {
    repo.findById.mockResolvedValue(null);
    expect((await request(buildApp()).put('/m1/role').send({ role: 'CLOSER' })).status).toBe(404);
    expect((await request(buildApp()).put('/m1/role').send({ role: {} })).status).toBe(400);
    expect((await request(buildApp()).put('/m1/role')).status).toBe(400);

    repo.findById.mockResolvedValue({ id: 'm1', role: 'OWNER' });
    repo.countOwners.mockResolvedValue(1);
    expect((await request(buildApp()).put('/m1/role').send({ role: 'CLOSER' })).status).toBe(409);
  });
});

describe('PUT/POST /prompts — validateRequest recebe os segmentos (antes rejeitava todo corpo válido)', () => {
  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as never as { user: object }).user = { id: 'u1', organizationId: 'org-1', role: 'ADMIN' };
      next();
    });
    app.use('/api/prompts', promptRoutes);
    app.use(errorHandler);
    return app;
  }

  it('PUT com { variables } válido → 200 e escopo do tenant preservado', async () => {
    promptServiceMock.updatePromptVariables.mockResolvedValue({ id: 'p1' });
    const res = await request(buildApp()).put('/api/prompts/p1').send({ variables: { a: 1 } });
    expect(res.status).toBe(200);
    expect(promptServiceMock.updatePromptVariables).toHaveBeenCalledWith('org-1', 'p1', { a: 1 });
  });

  it('PUT sem variables → 400; prompt de outro tenant/inexistente → 404', async () => {
    expect((await request(buildApp()).put('/api/prompts/p1').send({})).status).toBe(400);
    promptServiceMock.updatePromptVariables.mockResolvedValue(null);
    expect(
      (await request(buildApp()).put('/api/prompts/p1').send({ variables: {} })).status,
    ).toBe(404);
  });

  it('POST com { name, category } válido → 201; sem category → 400', async () => {
    promptServiceMock.createPrompt.mockResolvedValue({ id: 'p2' });
    const ok = await request(buildApp()).post('/api/prompts').send({ name: 'n', category: 'c' });
    expect(ok.status).toBe(201);
    expect((await request(buildApp()).post('/api/prompts').send({ name: 'n' })).status).toBe(400);
  });
});

describe('SellerCoachingService — IA ausente/falha vira erro explícito (409 AI_NOT_CONFIGURED / 502), nunca 500', () => {
  const data = {
    sellerName: 'Ana',
    callsMade: 1,
    meetingsScheduled: 1,
    dealsClosed: 0,
    conversionRatePercent: 0,
    avgTicket: 0,
  };

  it('sem motor de IA configurado → 409 AI_NOT_CONFIGURED, sem relatório fabricado', async () => {
    aiMock.getAiModel.mockReturnValue({
      invoke: vi.fn().mockRejectedValue(new Error('Nenhum motor de IA configurado. Defina X')),
    });
    await expect(new SellerCoachingService().generateCoachingReport(data)).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'AI_NOT_CONFIGURED' },
    });
  });

  it('AppError 503 do gateway também vira 409 AI_NOT_CONFIGURED', async () => {
    aiMock.getAiModel.mockReturnValue({
      invoke: vi.fn().mockRejectedValue(new AppError('Nenhum motor de IA configurado.', 503)),
    });
    await expect(new SellerCoachingService().generateCoachingReport(data)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('falha do provedor → 502', async () => {
    aiMock.getAiModel.mockReturnValue({ invoke: vi.fn().mockRejectedValue(new Error('timeout')) });
    await expect(new SellerCoachingService().generateCoachingReport(data)).rejects.toMatchObject({
      statusCode: 502,
    });
  });
});

describe('Limites do contrato Zod — valores fora do tipo da coluna deixam de virar 500 no Prisma', () => {
  const base = { legalName: 'A', tradeName: 'A' };

  it('empresa: faixa de estimatedRevenue/employeeCount', () => {
    expect(companySchema.safeParse({ ...base, estimatedRevenue: -1.79e308 }).success).toBe(false);
    expect(companySchema.safeParse({ ...base, employeeCount: 2 ** 40 }).success).toBe(false);
    expect(companySchema.safeParse({ ...base, employeeCount: 50, estimatedRevenue: 1e6 }).success).toBe(
      true,
    );
  });

  it('atividade: leadId vazio é 400 (antes violava Activity_leadId_fkey)', () => {
    const ok = { type: 'Ligação', owner: 'Ana', date: '2026-01-01', leadId: 'l1' };
    expect(activitySchema.safeParse({ ...ok, leadId: '' }).success).toBe(false);
    expect(activitySchema.partial().safeParse({ leadId: '' }).success).toBe(false);
    expect(activitySchema.safeParse(ok).success).toBe(true);
  });
});
