import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LIVIA42 (auditoria deals/pipelines, main 71dbc6cb): o gate CYC-007 só
 * olhava o status — `updateLead`/`createLead` com `pipelineStageId` da etapa
 * ganha fechavam o negócio (o repositório sincroniza status/closedAt a partir
 * da etapa) sem ator nem evidência. Etapa ganha explícita é fechamento:
 * mesma regra do status "Negócios Ganhos".
 * Destino: src/features/crm/application/__tests__/LeadUseCases.wonStageGate.test.ts
 */
const ensureManualDealClosureAllowed = vi.fn();
vi.mock('../dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: (...args: unknown[]) => ensureManualDealClosureAllowed(...args),
}));
vi.mock('../../infra/PrismaDealClosureGate.js', () => ({
  prismaDealClosureGate: { marker: 'prisma-deal-closure-gate' },
}));

const broadcastEvent = vi.fn();
vi.mock('../../../../lib/eventsBus.js', () => ({
  broadcastEvent: (...args: unknown[]) => broadcastEvent(...args),
}));
vi.mock('../../../../lib/queue/bitrixOutbound.queue.js', () => ({
  queueLeadPushToBitrix: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../../lib/queue/externalCrmOutbound.queue.js', () => ({
  queueLeadPushToExternalCrms: vi.fn().mockResolvedValue(undefined),
}));
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../../../../lib/logger.js', () => ({ logger }));

const prismaMock = {
  crmPipelineStage: { findFirst: vi.fn() },
  lead: { findFirst: vi.fn().mockResolvedValue(null) },
  user: { findFirst: vi.fn().mockResolvedValue(null) },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../services/assignment.service.js', () => ({
  assignLeadRoundRobin: vi.fn().mockResolvedValue(null),
}));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases(overrides: Record<string, unknown> = {}) {
  const repository = {
    findById: vi
      .fn()
      .mockResolvedValue({
        id: 'lead-1',
        bitrixLeadId: null,
        status: 'Proposta Enviada',
        funnel: 'Negocio',
      }),
    create: vi.fn().mockResolvedValue({ id: 'lead-new', bitrixLeadId: null, owner: 'user-1' }),
    update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    updateStatus: vi.fn().mockResolvedValue({ id: 'lead-new', bitrixLeadId: null }),
    ...overrides,
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases — fechamento pela etapa ganha explícita (FIX-LIVIA42)', () => {
  it('updateLead para etapa isWon sem actorUserId: 401, sem gate e sem persistir', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: true,
      leadStatus: 'Negocios_Ganhos',
      pipeline: { entity: 'Negocio' },
    });
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.updateLead('org-1', 'lead-1', { pipelineStageId: 'stage-ganho' }),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('updateLead para etapa ganha com ator: gate antes de persistir e DEAL_WON', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: false,
      leadStatus: 'Negocios_Ganhos',
      pipeline: { entity: 'Negocio' },
    });
    const { useCases, repository } = makeUseCases();

    await useCases.updateLead('org-1', 'lead-1', { pipelineStageId: 'stage-ganho' }, 'user-42');

    expect(ensureManualDealClosureAllowed).toHaveBeenCalledWith(
      { marker: 'prisma-deal-closure-gate' },
      { organizationId: 'org-1', leadId: 'lead-1', actorUserId: 'user-42' },
    );
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      pipelineStageId: 'stage-ganho',
    });
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1' },
    });
  });

  it('gate rejeita (ator não confiável): não persiste o fechamento pela etapa', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: true,
      leadStatus: 'Proposta_Enviada',
      pipeline: { entity: 'Negocio' },
    });
    ensureManualDealClosureAllowed.mockRejectedValueOnce(
      Object.assign(new Error('untrusted-trigger'), { statusCode: 403 }),
    );
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.updateLead('org-1', 'lead-1', { pipelineStageId: 'stage-ganho' }, 'ai-agente'),
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(repository.update).not.toHaveBeenCalled();
    expect(broadcastEvent).not.toHaveBeenCalled();
  });

  it('etapa aberta explícita: sem gate, comportamento atual preservado', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: false,
      leadStatus: 'Proposta_Enviada',
      pipeline: { entity: 'Negocio' },
    });
    const { useCases, repository } = makeUseCases();

    await useCases.updateLead('org-1', 'lead-1', { pipelineStageId: 'stage-proposta' });

    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalled();
  });

  it('createLead já na etapa ganha sem ator: 401 e nada é criado', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: true,
      leadStatus: 'Negocios_Ganhos',
      pipeline: { entity: 'Negocio' },
    });
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.createLead('org-1', {
        status: 'Nova Oportunidade',
        funnel: 'Negocio',
        pipelineStageId: 'stage-ganho',
        owner: 'user-1',
      } as never),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(repository.create).not.toHaveBeenCalled();
    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
  });

  it('createLead status ganho + etapa ganha com ator: nasce aberto sem a etapa, gate e só então grava a etapa', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: true,
      leadStatus: 'Negocios_Ganhos',
      pipeline: { entity: 'Negocio' },
    });
    const { useCases, repository } = makeUseCases();

    await useCases.createLead(
      'org-1',
      {
        status: 'Negócios Ganhos',
        funnel: 'Negocio',
        pipelineStageId: 'stage-ganho',
        owner: 'user-1',
      } as never,
      { userId: 'user-42', role: 'GESTOR' },
    );

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ pipelineStageId: null, status: 'Lead Recebido' }),
    );
    expect(ensureManualDealClosureAllowed).toHaveBeenCalledWith(
      { marker: 'prisma-deal-closure-gate' },
      { organizationId: 'org-1', leadId: 'lead-new', actorUserId: 'user-42' },
    );
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-new', {
      pipelineStageId: 'stage-ganho',
    });
    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-new' },
    });
  });

  it('createLead status ganho + etapa ganha com gate rejeitando: residual aberto, sem etapa ganha gravada', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      isWon: true,
      leadStatus: 'Negocios_Ganhos',
      pipeline: { entity: 'Negocio' },
    });
    ensureManualDealClosureAllowed.mockRejectedValueOnce(
      Object.assign(new Error('gate-evidence-failed'), { statusCode: 403 }),
    );
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.createLead(
        'org-1',
        {
          status: 'Negócios Ganhos',
          funnel: 'Negocio',
          pipelineStageId: 'stage-ganho',
          owner: 'user-1',
        } as never,
        { userId: 'user-42', role: 'GESTOR' },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ pipelineStageId: null, status: 'Lead Recebido' }),
    );
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(broadcastEvent).not.toHaveBeenCalled();
  });
});
