import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Priorização de pipeline por probabilidade de fechamento (item 4 de "IA Agêntica de Vendas"):
 * até esta mudança, `findAllWithFilters` ordenava só por `createdAt desc` — o Kanban inteiro
 * herdava essa ordem sem nenhum critério de probabilidade. Cobre o novo `orderBy` e o join
 * (não N+1) com o `forecastProbabilityAi` mais recente do Copiloto IA.
 */
const prismaMock = {
  lead: {
    findMany: vi.fn(),
    count: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  },
  copilotoDealHealthSnapshot: { findMany: vi.fn() },
  crmPipelineStage: { findFirst: vi.fn() },
  // Modelos consultados por assertLeadRelationsInTenant (tenancy, handoff 01A→04).
  company: { findFirst: vi.fn() },
  contact: { findFirst: vi.fn() },
  crmPipeline: { findFirst: vi.fn() },
};

vi.mock('../../../../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/search/index.js', () => ({ searchLeadIds: vi.fn() }));
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: vi.fn(),
}));
const recordStageTransitionMock = vi.fn();
vi.mock('../../../../shared/services/leadStageHistory.service.js', () => ({
  recordStageTransition: recordStageTransitionMock,
}));

const { PrismaLeadRepository } = await import('../PrismaLeadRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaLeadRepository.findAllWithFilters — priorização por probabilidade', () => {
  it('ordena por probabilidade (nulls last), depois última interação (nulls last), depois criação — nunca só por createdAt', async () => {
    prismaMock.lead.findMany.mockResolvedValue([]);
    prismaMock.lead.count.mockResolvedValue(0);

    const repo = new PrismaLeadRepository();
    await repo.findAllWithFilters('org-1');

    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { probability: { sort: 'desc', nulls: 'last' } },
          { lastInteraction: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
          { id: 'asc' },
        ],
      }),
    );
  });

  it('anexa o forecastProbabilityAi mais recente por lead, numa única query em lote (sem N+1)', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido' },
      { id: 'lead-2', status: 'Lead_Recebido' },
    ]);
    prismaMock.lead.count.mockResolvedValue(2);
    prismaMock.copilotoDealHealthSnapshot.findMany.mockResolvedValue([
      { leadId: 'lead-1', forecastProbabilityAi: 72 },
    ]);

    const repo = new PrismaLeadRepository();
    const result = await repo.findAllWithFilters('org-1');

    expect(prismaMock.copilotoDealHealthSnapshot.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.copilotoDealHealthSnapshot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1', leadId: { in: ['lead-1', 'lead-2'] } },
        distinct: ['leadId'],
      }),
    );

    const byId = Object.fromEntries(
      (result.data as unknown as { id: string; forecastProbabilityAi: number | null }[]).map(
        (lead) => [lead.id, lead.forecastProbabilityAi],
      ),
    );
    expect(byId['lead-1']).toBe(72);
    // lead-2 nunca teve conversa processada pelo Copiloto IA — null, nunca 0 fabricado.
    expect(byId['lead-2']).toBeNull();
  });

  it('não consulta o Copiloto IA quando a página de leads vem vazia', async () => {
    prismaMock.lead.findMany.mockResolvedValue([]);
    prismaMock.lead.count.mockResolvedValue(0);

    const repo = new PrismaLeadRepository();
    await repo.findAllWithFilters('org-1');

    expect(prismaMock.copilotoDealHealthSnapshot.findMany).not.toHaveBeenCalled();
  });
});

/**
 * CRM-011 (docs/audits/repository-debt-audit/agents/CRM.md): `Lead.status` (LeadStatus fixo) e
 * `Lead.pipelineStageId` (a etapa de um CrmPipeline configurável por organização) são duas
 * representações independentes do mesmo conceito de "etapa atual". Antes desta correção,
 * `updateStatus`/`update` só escreviam `status`, deixando `pipelineStageId` congelado na etapa
 * anterior — exatamente o caminho usado pelo Kanban legado (`CrmBoard.tsx`, PUT /api/leads/:id
 * {status}) e por `LeadUseCases.updateLeadStatus` (agentes de IA). Estes testes provam que a
 * escrita de `status` por QUALQUER um dos dois métodos agora também resolve e grava a
 * `CrmPipelineStage` correspondente (mais o registro em LeadStageHistory via
 * recordStageTransition) — se a sincronia regredir, `pipelineStageId` volta a divergir
 * silenciosamente de `status` e este teste falha.
 */
describe('PrismaLeadRepository — sincronia CRM-011 (status ⇄ pipelineStage)', () => {
  const matchedStage = {
    id: 'stage-proposta',
    name: 'Proposta Enviada',
    probability: 45,
    isWon: false,
    isLost: false,
    pipelineId: 'pipeline-negocio',
    leadStatus: 'Proposta_Enviada',
  };

  it('updateStatus: além de `status`, grava pipelineId/pipelineStageId/probability e registra a transição', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Nova_Oportunidade',
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(matchedStage);
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
      timeline: [],
    });

    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Proposta Enviada');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'lead-1',
          organizationId: 'org-1',
          deletedAt: null,
          status: 'Nova_Oportunidade',
        },
        data: expect.objectContaining({
          status: 'Proposta_Enviada',
          pipelineId: 'pipeline-negocio',
          pipelineStageId: 'stage-proposta',
          probability: 45,
        }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ id: 'stage-proposta', name: 'Proposta Enviada' }),
      'pipeline-negocio',
    );
  });

  it('updateStatus: não registra transição nem sobrescreve o pipeline quando nenhuma CrmPipelineStage mapeia o novo status', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      pipelineId: null,
      pipelineStageId: null,
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Cadencia_Iniciada',
      company: null,
      contact: null,
      timeline: [],
    });

    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Cadência Iniciada');

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data).not.toHaveProperty('pipelineStageId');
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('updateStatus: extraFields (owner/tags) entram na MESMA prisma.lead.update do status — sem segunda escrita', async () => {
    // Regressão do risco de gravação parcial no batchUpdateLeads: status + owner/tags em duas
    // updates separadas deixava o status persistido quando a segunda falhava. Com extraFields
    // os campos de formulário são gravados atomicamente junto do status, numa única query.
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Nova_Oportunidade',
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Qualificacao_SDR',
      company: null,
      contact: null,
      timeline: [],
    });

    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Qualificação (SDR)', {
      owner: 'user-9',
      tags: ['vip', 'evento'],
    });

    expect(prismaMock.lead.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'lead-1',
          organizationId: 'org-1',
          deletedAt: null,
          status: 'Nova_Oportunidade',
        },
        data: expect.objectContaining({
          status: 'Qualificacao_SDR',
          owner: 'user-9',
          tags: ['vip', 'evento'],
        }),
      }),
    );
  });

  it('updateStatus: reenviar o status atual não move etapa customizada nem gera transição/timeline (33ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-customizada-proposta',
      closedAt: null,
      funnel: 'Negocio',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
      timeline: [],
    });

    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Proposta Enviada', { owner: 'user-9' });

    expect(prismaMock.crmPipelineStage.findFirst).not.toHaveBeenCalled();
    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data).toMatchObject({ status: 'Proposta_Enviada', owner: 'user-9' });
    expect(call.data).not.toHaveProperty('pipelineId');
    expect(call.data).not.toHaveProperty('pipelineStageId');
    expect(call.data).not.toHaveProperty('probability');
    expect(call.data.closedAt).toBeNull();
    expect(call.data).not.toHaveProperty('timeline');
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('update(): quando o payload muda `status` sem gerenciar pipeline explicitamente, sincroniza pipelineId/pipelineStageId/probability', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      expectedCloseAt: null,
      owner: null,
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(matchedStage);
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });

    const repo = new PrismaLeadRepository();
    await repo.update('org-1', 'lead-1', { status: 'Proposta Enviada' });

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          pipelineId: 'pipeline-negocio',
          pipelineStageId: 'stage-proposta',
          probability: 45,
        }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
  });

  it('update(): não sincroniza a partir de `status` quando o payload já traz pipelineId/pipelineStageId explícitos', async () => {
    // assertLeadRelationsInTenant valida as FKs explícitas do payload contra o tenant —
    // o findFirst do stage aqui é a checagem de tenancy, não a sincronia CRM-011.
    prismaMock.crmPipeline.findFirst.mockResolvedValue({ id: 'pipeline-custom' });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-custom',
      pipelineId: 'pipeline-custom',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });

    const repo = new PrismaLeadRepository();
    await repo.update('org-1', 'lead-1', {
      status: 'Proposta Enviada',
      pipelineId: 'pipeline-custom',
      pipelineStageId: 'stage-custom',
    });

    // A etapa explícita do payload é preservada (sem sobrescrita pela etapa "casada" do status)…
    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.pipelineStageId).toBe('stage-custom');
    // FIX-PIPELINES-26: a sincronia CRM-011 não rodou, mas a transição por etapa
    // explícita agora é registrada no histórico (antes ficava fora do Aging).
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * Tenancy (handoff 01A→04, onda-paralela-8): `companyId`/`contactId`/`pipelineId`/
 * `pipelineStageId` chegavam do body via leadSchema e eram gravados por spread sem verificar se
 * pertenciam ao organizationId — vínculo cross-tenant persistia (e vazava PII sob ausência de
 * RLS). Agora cada FK referenciada é validada com findFirst escopado por tenant; id estrangeiro
 * → AppError 400 antes de qualquer escrita.
 */
describe('PrismaLeadRepository — validação de tenant das FKs (handoff 01A→04)', () => {
  it('create(): rejeita companyId de outro tenant com 400, sem gravar', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.create('org-1', { status: 'Lead Recebido', companyId: 'company-de-outro-tenant' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.create).not.toHaveBeenCalled();
  });

  it('create(): rejeita contactId de outro tenant com 400, sem gravar', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.create('org-1', {
        status: 'Lead Recebido',
        companyId: 'company-1',
        contactId: 'contact-de-outro-tenant',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('create(): rejeita pipelineStageId cujo pipeline é de outro tenant com 400', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.create('org-1', { status: 'Lead Recebido', pipelineStageId: 'stage-estrangeira' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    // A query de validação é escopada pelo tenant do pipeline, nunca pelo id solto.
    expect(prismaMock.crmPipelineStage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'stage-estrangeira',
          pipeline: { organizationId: 'org-1', active: true, deletedAt: null, entity: 'Lead' },
        },
      }),
    );
  });

  it('create(): rejeita pipelineId inativo/soft-deleted com 400, sem gravar (19ª frente)', async () => {
    // Pipeline do próprio tenant, mas inativo ou excluído: o filtro active/deletedAt
    // não encontra a linha — antes a checagem era só de tenant e o vínculo gravava.
    prismaMock.crmPipeline.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.create('org-1', { status: 'Lead Recebido', pipelineId: 'pipeline-inativo' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.crmPipeline.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'pipeline-inativo',
          organizationId: 'org-1',
          active: true,
          deletedAt: null,
          entity: 'Lead',
        },
      }),
    );
    expect(prismaMock.lead.create).not.toHaveBeenCalled();
  });

  it('update(): rejeita pipelineStageId de pipeline inativo/soft-deleted com 400 (19ª frente)', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-de-pipeline-excluido' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.crmPipelineStage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'stage-de-pipeline-excluido',
          pipeline: { organizationId: 'org-1', active: true, deletedAt: null },
        },
      }),
    );
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('create(): rejeita pipelineStageId de pipeline do outro funil com 400, sem gravar (20ª frente)', async () => {
    // Lead (default) apontando para etapa do Funil de Negócios: cross-funnel que
    // updateLeadStage/board rejeitam — o filtro de entidade não encontra a etapa.
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.create('org-1', { status: 'Lead Recebido', pipelineStageId: 'stage-de-negocio' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.crmPipelineStage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'stage-de-negocio',
          pipeline: { organizationId: 'org-1', active: true, deletedAt: null, entity: 'Lead' },
        },
      }),
    );
    expect(prismaMock.lead.create).not.toHaveBeenCalled();
  });

  it('update(): rejeita pipelineId do outro funil usando o funnel atual do registro (20ª frente)', async () => {
    // Payload sem funnel: vale o funil atual (Negócio) — pipeline de Leads não serve.
    prismaMock.lead.findFirst.mockResolvedValue({ funnel: 'Negocio' });
    prismaMock.crmPipeline.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.update('org-1', 'lead-1', { pipelineId: 'pipeline-de-leads' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.crmPipeline.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'pipeline-de-leads',
          organizationId: 'org-1',
          active: true,
          deletedAt: null,
          entity: 'Negocio',
        },
      }),
    );
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('create(): etapa explícita sem pipelineId deriva o pipeline dono da etapa (21ª frente)', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-1',
      pipelineId: 'pipeline-dono',
    });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', { status: 'Lead Recebido', pipelineStageId: 'stage-1' });

    const call = prismaMock.lead.create.mock.calls[0][0];
    expect(call.data.pipelineId).toBe('pipeline-dono');
    expect(call.data.pipelineStageId).toBe('stage-1');
  });

  it('create(): status de fechamento grava closedAt, aberto não grava (23ª frente)', async () => {
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Negocios_Ganhos',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', { status: 'Negócios Ganhos', funnel: 'Negocio' });
    const closedCall = prismaMock.lead.create.mock.calls[0][0];
    expect(closedCall.data.closedAt).toBeInstanceOf(Date);

    await repo.create('org-1', { status: 'Lead Recebido' });
    const openCall = prismaMock.lead.create.mock.calls[1][0];
    expect(openCall.data.closedAt).toBeUndefined();
  });

  it('create(): etapa explícita ganho/perdido grava closedAt mesmo com status aberto (23ª frente)', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-ganha',
      pipelineId: 'pipeline-dono',
      isWon: true,
      isLost: false,
    });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', { status: 'Lead Recebido', pipelineStageId: 'stage-ganha' });

    const call = prismaMock.lead.create.mock.calls[0][0];
    expect(call.data.closedAt).toBeInstanceOf(Date);
    expect(call.data.pipelineId).toBe('pipeline-dono');
  });

  it('update(): etapa explícita ganho sem status grava closedAt (24ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-dono',
      pipelineStageId: 'stage-aberta',
      closedAt: null,
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-ganha',
      pipelineId: 'pipeline-dono',
      isWon: true,
      isLost: false,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-ganha' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.closedAt).toBeInstanceOf(Date);
    expect(call.data.pipelineStageId).toBe('stage-ganha');
  });

  it('update(): voltar para etapa aberta sem status limpa closedAt (24ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-dono',
      pipelineStageId: 'stage-ganha',
      closedAt: new Date('2026-11-20T12:00:00Z'),
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-aberta',
      pipelineId: 'pipeline-dono',
      isWon: false,
      isLost: false,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-aberta' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.closedAt).toBeNull();
  });

  it('create/update(): etapa explícita sincroniza probability, override preservado (25ª frente)', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-ganha',
      pipelineId: 'pipeline-dono',
      isWon: true,
      isLost: false,
      probability: 100,
    });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-dono',
      pipelineStageId: 'stage-aberta',
      closedAt: null,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', { status: 'Lead Recebido', pipelineStageId: 'stage-ganha' });
    expect(prismaMock.lead.create.mock.calls[0][0].data.probability).toBe(100);

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-ganha' });
    expect(prismaMock.lead.update.mock.calls[0][0].data.probability).toBe(100);

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-ganha', probability: 40 });
    expect(prismaMock.lead.update.mock.calls[1][0].data.probability).toBe(40);
  });

  it('update(): etapa explícita sem status sincroniza status e registra transição (26ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-dono',
      pipelineStageId: 'stage-aberta',
      closedAt: null,
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-ganha',
      name: 'Negócios Ganhos',
      pipelineId: 'pipeline-dono',
      isWon: true,
      isLost: false,
      probability: 100,
      leadStatus: 'Negocios_Ganhos',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Negocios_Ganhos',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-ganha' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.status).toBe('Negocios_Ganhos');
    expect(call.data.closedAt).toBeInstanceOf(Date);
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ id: 'stage-ganha', probability: 100 }),
      'pipeline-dono',
    );
  });

  it('create(): etapa explícita sincroniza status e registra nascimento no histórico (27ª frente)', async () => {
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-ganha',
      name: 'Negócios Ganhos',
      pipelineId: 'pipeline-dono',
      isWon: true,
      isLost: false,
      probability: 100,
      leadStatus: 'Negocios_Ganhos',
    });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Negocios_Ganhos',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', { status: 'Lead Recebido', pipelineStageId: 'stage-ganha' });

    const call = prismaMock.lead.create.mock.calls[0][0];
    expect(call.data.status).toBe('Negocios_Ganhos');
    expect(call.data.closedAt).toBeInstanceOf(Date);
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ id: 'stage-ganha', probability: 100 }),
      'pipeline-dono',
    );
  });

  it('create(): pipeline explícito sem etapa resolve etapa do status, probability e histórico (28ª frente)', async () => {
    prismaMock.crmPipeline.findFirst.mockResolvedValue({ id: 'pipeline-custom' });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-proposta',
      name: 'Proposta Enviada',
      pipelineId: 'pipeline-custom',
      isWon: false,
      isLost: false,
      probability: 60,
      leadStatus: 'Proposta_Enviada',
    });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', { status: 'Proposta Enviada', pipelineId: 'pipeline-custom' });

    const call = prismaMock.lead.create.mock.calls[0][0];
    expect(call.data.pipelineId).toBe('pipeline-custom');
    expect(call.data.pipelineStageId).toBe('stage-proposta');
    expect(call.data.probability).toBe(60);
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ id: 'stage-proposta', probability: 60 }),
      'pipeline-custom',
    );
  });

  it('update(): pipeline explícito sem etapa resolve etapa do status, probability e histórico (29ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-custom',
      pipelineStageId: 'stage-antiga',
      status: 'Lead_Recebido',
      closedAt: null,
    });
    prismaMock.crmPipeline.findFirst.mockResolvedValue({ id: 'pipeline-custom' });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-proposta',
      name: 'Proposta Enviada',
      pipelineId: 'pipeline-custom',
      isWon: false,
      isLost: false,
      probability: 60,
      leadStatus: 'Proposta_Enviada',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', {
      pipelineId: 'pipeline-custom',
      status: 'Proposta Enviada',
    });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.where.pipelineStageId).toBe('stage-antiga');
    expect(call.data.pipelineStageId).toBe('stage-proposta');
    expect(call.data.probability).toBe(60);
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ id: 'stage-proposta', probability: 60 }),
      'pipeline-custom',
    );
  });

  it('create/update(): closedAt segue o status efetivo da etapa explícita (30ª frente)', async () => {
    // Create na etapa aberta com status de fechamento no payload: o status
    // gravado é o da etapa (aberto), então não pode nascer com closedAt.
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-proposta',
      name: 'Proposta Enviada',
      pipelineId: 'pipeline-dono',
      isWon: false,
      isLost: false,
      probability: 60,
      leadStatus: 'Proposta_Enviada',
    });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', {
      status: 'Negócios Ganhos',
      funnel: 'Negocio',
      pipelineStageId: 'stage-proposta',
    });
    const createCall = prismaMock.lead.create.mock.calls[0][0];
    expect(createCall.data.status).toBe('Proposta_Enviada');
    expect(createCall.data.closedAt).toBeUndefined();

    // Update do ganho de volta para a etapa aberta sem status: status reabre
    // pelo leadStatus da etapa e o closedAt precisa limpar junto.
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-dono',
      pipelineStageId: 'stage-ganha',
      status: 'Negocios_Ganhos',
      closedAt: new Date('2026-11-20T12:00:00Z'),
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-proposta' });
    const updateCall = prismaMock.lead.update.mock.calls[0][0];
    expect(updateCall.data.status).toBe('Proposta_Enviada');
    expect(updateCall.data.closedAt).toBeNull();
  });

  it('update(): reenviar o pipeline atual sem status não move a etapa customizada (31ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-custom',
      pipelineStageId: 'stage-custom',
      status: 'Proposta_Enviada',
      closedAt: null,
    });
    prismaMock.crmPipeline.findFirst.mockResolvedValue({ id: 'pipeline-custom' });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-proposta',
      name: 'Proposta Enviada',
      pipelineId: 'pipeline-custom',
      isWon: false,
      isLost: false,
      probability: 60,
      leadStatus: 'Proposta_Enviada',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { pipelineId: 'pipeline-custom', title: 'Editado' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.pipelineStageId).toBeUndefined();
    expect(call.data.probability).toBeUndefined();
    expect(call.data.closedAt).toBeUndefined();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('update(): reenviar o status atual não move a etapa customizada (32ª frente)', async () => {
    // Formulário de edição completo reenvia status (e pipeline) atuais junto
    // do campo editado: sem mudança de status não há movimentação, então a
    // etapa customizada, a probability e o closedAt ficam como estão e
    // nenhuma transição fantasma entra no histórico.
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-custom',
      pipelineStageId: 'stage-custom',
      status: 'Proposta_Enviada',
      closedAt: null,
    });
    prismaMock.crmPipeline.findFirst.mockResolvedValue({ id: 'pipeline-custom' });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', {
      pipelineId: 'pipeline-custom',
      status: 'Proposta Enviada',
      title: 'Editado',
    });
    await repo.update('org-1', 'lead-1', { status: 'Proposta Enviada', title: 'Editado 2' });

    expect(prismaMock.crmPipelineStage.findFirst).not.toHaveBeenCalled();
    for (const call of prismaMock.lead.update.mock.calls) {
      expect(call[0].data.pipelineStageId).toBeUndefined();
      expect(call[0].data.probability).toBeUndefined();
      expect(call[0].data.closedAt).toBeUndefined();
    }
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('update(): limpar só a etapa rejeita 400 sem gravar; já sem etapa é no-op (34ª frente)', async () => {
    // pipelineStageId: null (optionalRef) deixava o registro "Sem estágio"
    // dentro do pipeline com status/probability/closedAt da etapa removida.
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-ganhos',
    });
    const repo = new PrismaLeadRepository();

    await expect(repo.update('org-1', 'lead-1', { pipelineStageId: null })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      repo.update('org-1', 'lead-1', { pipelineId: 'pipeline-novo', pipelineStageId: null }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();

    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: null,
      pipelineStageId: null,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    await repo.update('org-1', 'lead-1', { pipelineStageId: null, title: 'Editado' });
    expect(prismaMock.lead.update).toHaveBeenCalledTimes(1);
  });

  it('update(): reenviar a etapa atual não sobrescreve probability/status/closedAt (35ª frente)', async () => {
    // Formulário de edição completo reenvia pipelineStageId atual junto do
    // campo editado: sem movimentação, a sincronia das frentes 25/26 não
    // pode apagar a probability customizada nem trocar status/closedAt.
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Negocio',
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-custom',
      status: 'Proposta_Enviada',
      closedAt: null,
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-custom',
      name: 'Proposta customizada',
      pipelineId: 'pipeline-negocio',
      isWon: false,
      isLost: false,
      probability: 60,
      leadStatus: 'Qualificacao_SDR',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-custom', title: 'Editado' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.title).toBe('Editado');
    expect(call.data.probability).toBeUndefined();
    expect(call.data.status).toBeUndefined();
    expect(call.data.closedAt).toBeUndefined();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('update(): etapa de outro pipeline sem pipelineId move o par consistente (21ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-antigo',
      pipelineStageId: 'stage-antiga',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-nova',
      pipelineId: 'pipeline-novo',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { pipelineStageId: 'stage-nova' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.data.pipelineId).toBe('pipeline-novo');
    expect(call.data.pipelineStageId).toBe('stage-nova');
  });

  it('update(): trocar só o pipeline mantendo etapa do anterior rejeita 400 sem gravar (21ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-antigo',
      pipelineStageId: 'stage-antiga',
    });
    const repo = new PrismaLeadRepository();

    await expect(
      repo.update('org-1', 'lead-1', { pipelineId: 'pipeline-novo' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('update(): trocar só o funnel rejeita 409 sem gravar (22ª frente)', async () => {
    // Funnel novo com pipeline/etapa do funil anterior: cross-funnel e conversão
    // contornada (sem timeline/guarda de fechado do convertLead).
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-de-leads',
      pipelineStageId: 'stage-de-leads',
    });
    const repo = new PrismaLeadRepository();

    await expect(repo.update('org-1', 'lead-1', { funnel: 'Negocio' })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('update(): reenviar o mesmo funnel é no-op permitido (22ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      funnel: 'Lead',
      pipelineId: 'pipeline-de-leads',
      pipelineStageId: 'stage-de-leads',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { funnel: 'Lead', title: 'Novo título' });

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.where.funnel).toBe('Lead');
    expect(call.data.funnel).toBe('Lead');
    expect(call.data.title).toBe('Novo título');
  });

  it('update(): rejeita companyId estrangeiro com 400 antes do update', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await expect(
      repo.update('org-1', 'lead-1', { companyId: 'company-de-outro-tenant' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('update(): FKs nulas (limpeza de vínculo) não disparam validação nem bloqueiam', async () => {
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', { companyId: null, contactId: null });

    expect(prismaMock.company.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.contact.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.lead.update).toHaveBeenCalled();
  });

  // FIX-LEADS-TENANT-20261215: contato e empresa do lead precisam ser coerentes entre si,
  // não só do mesmo tenant; e vínculo soft-deletado não é vínculo válido.
  it('create(): rejeita contato de outra empresa (mesmo tenant) com 400, sem gravar', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'company-2' });
    const repo = new PrismaLeadRepository();

    await expect(
      repo.create('org-1', {
        status: 'Lead Recebido',
        companyId: 'company-1',
        contactId: 'contact-1',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Contato vinculado não pertence à empresa vinculada.',
    });
    expect(prismaMock.lead.create).not.toHaveBeenCalled();
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'company-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
    expect(prismaMock.contact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
  });

  it('create(): aceita contato pertencente à empresa vinculada', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'company-1' });
    prismaMock.lead.create.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.create('org-1', {
      status: 'Lead Recebido',
      companyId: 'company-1',
      contactId: 'contact-1',
    });

    expect(prismaMock.lead.create).toHaveBeenCalled();
  });

  it('update() parcial: trocar só o contato para contato de outra empresa é rejeitado (par efetivo)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ companyId: 'company-1', contactId: 'contact-0' });
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-1' });
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-9', companyId: 'company-2' });
    const repo = new PrismaLeadRepository();

    await expect(repo.update('org-1', 'lead-1', { contactId: 'contact-9' })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('update() parcial: trocar só a empresa mantendo contato da empresa antiga é rejeitado', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ companyId: 'company-1', contactId: 'contact-1' });
    prismaMock.company.findFirst.mockResolvedValue({ id: 'company-2' });
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'company-1' });
    const repo = new PrismaLeadRepository();

    await expect(repo.update('org-1', 'lead-1', { companyId: 'company-2' })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('update(): payload não força id/organizationId/soft-delete (FIX-LEADS-TENANT-2)', async () => {
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      company: null,
      contact: null,
    });
    const repo = new PrismaLeadRepository();

    await repo.update('org-1', 'lead-1', {
      title: 'Novo título',
      organizationId: 'org-2',
      deletedAt: new Date(),
    } as never);

    const call = prismaMock.lead.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'lead-1', organizationId: 'org-1', deletedAt: null });
    expect(call.data.organizationId).toBeUndefined();
    expect(call.data.id).toBeUndefined();
    expect(call.data.deletedAt).toBeUndefined();
  });

  it('delete(): converte P2025 (lead inexistente ou isolado por RLS) em AppError 404', async () => {
    prismaMock.lead.update.mockRejectedValue(
      Object.assign(new Error('Record to update not found.'), { code: 'P2025' }),
    );
    const repo = new PrismaLeadRepository();

    await expect(repo.delete('org-b', 'lead-de-org-a')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Lead not found',
    });
  });
});

/**
 * FIX-PIPELINES-DEALS-3 — caminho legado de `status` (Kanban legado/agentes de IA):
 * concorrência, soft-delete, closedAt e etapa sincronizada ativa/do mesmo funil.
 */
describe('PrismaLeadRepository — estágios/concorrência (3ª frente pipelines/deals)', () => {
  it('updateStatus: soft-deleted não é movível (404, sem escrita)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();
    await expect(repo.updateStatus('org-1', 'lead-1', 'Proposta Enviada')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('updateStatus: movimentação concorrente (P2025 na guarda) → 409, sem histórico', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Nova_Oportunidade',
      funnel: 'Negocio',
      closedAt: null,
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.lead.update.mockRejectedValue(
      Object.assign(new Error('Record to update not found.'), { code: 'P2025' }),
    );
    const repo = new PrismaLeadRepository();
    await expect(repo.updateStatus('org-1', 'lead-1', 'Proposta Enviada')).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('updateStatus: já fechado e continua fechado preserva o closedAt original', async () => {
    const closedAt = new Date('2026-11-20T12:00:00Z');
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Negocios_Ganhos',
      funnel: 'Negocio',
      closedAt,
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-ganhos',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Negocios_Ganhos',
      company: null,
      contact: null,
      timeline: [],
    });
    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Negócios Ganhos');
    expect(prismaMock.lead.update.mock.calls[0][0].data.closedAt).toBe(closedAt);
  });

  it('updateStatus: etapa sincronizada exige pipeline ativo e entidade do funil', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Nova_Oportunidade',
      funnel: 'Negocio',
      closedAt: null,
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
      timeline: [],
    });
    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Proposta Enviada');
    expect(prismaMock.crmPipelineStage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          pipeline: { organizationId: 'org-1', active: true, deletedAt: null, entity: 'Negocio' },
        }),
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('updateStatus: fallback no pipeline padrão também exige não-deletado e ordem determinística (18ª frente)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Nova_Oportunidade',
      funnel: 'Negocio',
      closedAt: null,
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
    });
    // Pipeline atual sem etapa compatível (ou soft-deleted): cai para o padrão.
    prismaMock.crmPipelineStage.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'stage-proposta-padrao',
      name: 'Proposta Enviada',
      probability: 45,
      isWon: false,
      isLost: false,
      pipelineId: 'pipeline-padrao',
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: 'Proposta_Enviada',
      company: null,
      contact: null,
      timeline: [],
    });
    const repo = new PrismaLeadRepository();
    await repo.updateStatus('org-1', 'lead-1', 'Proposta Enviada');
    expect(prismaMock.crmPipelineStage.findFirst).toHaveBeenCalledTimes(2);
    expect(prismaMock.crmPipelineStage.findFirst.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          pipeline: {
            organizationId: 'org-1',
            active: true,
            deletedAt: null,
            isDefault: true,
            entity: 'Negocio',
          },
        }),
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(prismaMock.lead.update.mock.calls[0][0].data).toEqual(
      expect.objectContaining({
        pipelineId: 'pipeline-padrao',
        pipelineStageId: 'stage-proposta-padrao',
        probability: 45,
      }),
    );
  });

  it('update(): com sincronia de etapa, guarda otimista + deletedAt no where; P2025 → 409', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      expectedCloseAt: null,
      owner: null,
      pipelineId: 'pipeline-negocio',
      pipelineStageId: 'stage-nova-oportunidade',
      status: 'Nova_Oportunidade',
      closedAt: null,
      funnel: 'Negocio',
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue({
      id: 'stage-proposta',
      name: 'Proposta Enviada',
      probability: 45,
      isWon: false,
      isLost: false,
      pipelineId: 'pipeline-negocio',
    });
    prismaMock.lead.update.mockRejectedValue(
      Object.assign(new Error('Record to update not found.'), { code: 'P2025' }),
    );
    const repo = new PrismaLeadRepository();
    await expect(
      repo.update('org-1', 'lead-1', { status: 'Proposta Enviada' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.lead.update.mock.calls[0][0].where).toEqual({
      id: 'lead-1',
      organizationId: 'org-1',
      deletedAt: null,
      pipelineStageId: 'stage-nova-oportunidade',
    });
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });
});

/**
 * Fatia 2 da timeline comercial (Cadu 41, D3/D4 do desenho): o `findById`
 * incluía a timeline inteira, sem teto e sem filtrar soft-delete — lead
 * antigo crescia o payload sem limite e evento expurgado/anônimo
 * (`deletedAt` preenchido) podia reaparecer no feed (risco LGPD).
 */
describe('PrismaLeadRepository.findById — teto e expurgo da timeline (Fatia 2)', () => {
  const baseLead = {
    id: 'lead-1',
    status: 'Lead_Recebido',
    company: null,
    contact: null,
    activities: [],
    internalNotes: [],
  };
  const event = (i: number) => ({
    id: `evt-${i}`,
    type: 'edition',
    description: `Evento sintético ${i}`,
    leadId: 'lead-1',
    createdAt: new Date(Date.UTC(2026, 11, 13, 12, 0, -i)),
    deletedAt: null,
  });

  it('consulta a timeline com deletedAt: null e take teto+1, corta em 50 e sinaliza timelineTruncated', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      ...baseLead,
      timeline: Array.from({ length: 51 }, (_, i) => event(i)),
    });

    const repo = new PrismaLeadRepository();
    const lead = (await repo.findById('org-1', 'lead-1')) as unknown as {
      timeline: unknown[];
      timelineTruncated: boolean;
    };

    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
        include: expect.objectContaining({
          timeline: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 51,
          },
        }),
      }),
    );
    expect(lead.timeline).toHaveLength(50);
    expect(lead.timelineTruncated).toBe(true);
  });

  it('não sinaliza truncamento quando a timeline cabe no teto (inclusive exatamente 50)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      ...baseLead,
      timeline: Array.from({ length: 50 }, (_, i) => event(i)),
    });

    const repo = new PrismaLeadRepository();
    const lead = (await repo.findById('org-1', 'lead-1')) as unknown as {
      timeline: unknown[];
      timelineTruncated: boolean;
    };

    expect(lead.timeline).toHaveLength(50);
    expect(lead.timelineTruncated).toBe(false);
  });

  it('lead inexistente ou de outro tenant continua null, sem sinal fabricado', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null);

    const repo = new PrismaLeadRepository();
    await expect(repo.findById('org-1', 'lead-de-outra-org')).resolves.toBeNull();
  });
});
