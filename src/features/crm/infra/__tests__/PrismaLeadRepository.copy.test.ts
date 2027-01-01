import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-47: a fronteira do adaptador Prisma seguia crua para chamador
 * direto (IA/interno/importação) — tenant/id/status/funnel/refs/owner/tags
 * em largura total ou com zero-width consultavam/gravavam fantasma, e
 * só-invisível passava como presente. Variante casa a forma limpa;
 * só-invisível é 400 sem consultar (owner/tags: limpa/deduplica).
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
  company: { findFirst: vi.fn() },
  contact: { findFirst: vi.fn() },
  crmPipeline: { findFirst: vi.fn() },
};

vi.mock('../../../../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/search/index.js', () => ({ searchLeadIds: vi.fn(async () => null) }));
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: vi.fn(),
}));
vi.mock('../../../../shared/services/leadStageHistory.service.js', () => ({
  recordStageTransition: vi.fn(),
}));

const { PrismaLeadRepository } = await import('../PrismaLeadRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaLeadRepository — cópia invisível/fullwidth na fronteira (FIX-LEADS-47)', () => {
  it('leitura: tenant/id/status/funnel/busca em variante consultam a forma limpa; só-invisível é 400 sem consultar', async () => {
    prismaMock.lead.findMany.mockResolvedValue([]);
    prismaMock.lead.count.mockResolvedValue(0);
    prismaMock.lead.findFirst.mockResolvedValue(null);
    const repo = new PrismaLeadRepository();

    await repo.findAllWithFilters(
      'ｏｒｇ-１\u200b',
      'Ｐｒｏｐｏｓｔａ Ｅｎｖｉａｄａ',
      1,
      50,
      'Ｌｅａｄ' as never,
      'Ａｃｍｅ\ufeff',
    );
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          status: 'Proposta_Enviada',
          funnel: 'Lead',
          OR: expect.arrayContaining([{ title: { contains: 'Acme', mode: 'insensitive' } }]),
        }),
      }),
    );

    await repo.findById('org-1\ufeff', 'ｌｅａｄ-１');
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      }),
    );

    await expect(repo.findById('\u200b\ufeff', 'lead-1')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(repo.findAllForExport('\u200b')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.findFirst).toHaveBeenCalledTimes(1);
  });

  it('escrita: create/update/updateStatus limpam refs/owner/tags/status/data; só-invisível não grava fantasma', async () => {
    prismaMock.company.findFirst.mockResolvedValue({ id: 'co-1' });
    prismaMock.contact.findFirst.mockResolvedValue({ id: 'ct-1', companyId: 'co-1' });
    prismaMock.lead.create.mockResolvedValue({ id: 'lead-1', status: 'Lead_Recebido' });
    prismaMock.lead.findFirst.mockResolvedValue({
      id: 'lead-1',
      status: 'Lead_Recebido',
      pipelineId: null,
      pipelineStageId: null,
      expectedCloseAt: null,
      owner: null,
    });
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.lead.update.mockResolvedValue({ id: 'lead-1', status: 'Proposta_Enviada' });
    const repo = new PrismaLeadRepository();

    await repo.create('ｏｒｇ-１', {
      status: 'Ｌｅａｄ Ｒｅｃｅｂｉｄｏ',
      companyId: 'ｃｏ-１\u200b',
      contactId: 'ｃｔ-１',
      owner: 'ｕｓｅｒ-１\ufeff',
      tags: ['ｖｉｐ', 'vip', '\u200b\ufeff'],
      expectedCloseAt: '２０２６-１２-３１' as never,
    });
    expect(prismaMock.company.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'co-1' }) }),
    );
    const createCall = prismaMock.lead.create.mock.calls[0][0];
    expect(createCall.data).toMatchObject({
      organizationId: 'org-1',
      status: 'Lead_Recebido',
      companyId: 'co-1',
      contactId: 'ct-1',
      owner: 'user-1',
      tags: ['vip'],
    });
    expect(createCall.data.expectedCloseAt).toBeInstanceOf(Date);

    await repo.updateStatus('org-1', 'ｌｅａｄ-１', 'Ｐｒｏｐｏｓｔａ Ｅｎｖｉａｄａ', {
      owner: '\u200b\ufeff',
      tags: ['ｅｖｅｎｔｏ', 'evento'],
    });
    const statusCall = prismaMock.lead.update.mock.calls.at(-1)[0];
    expect(statusCall.where).toEqual({
      id: 'lead-1',
      organizationId: 'org-1',
      status: 'Lead_Recebido',
      deletedAt: null,
    });
    expect(statusCall.data).toMatchObject({
      status: 'Proposta_Enviada',
      owner: null,
      tags: ['evento'],
    });

    await expect(repo.update('org-1', '\u200b', { owner: 'user-2' })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(repo.delete('org-1', '\ufeff')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('escrita: funnel fora do enum LeadFunnel é 400 sem gravar (typecheck #1330)', async () => {
    const repo = new PrismaLeadRepository();
    await expect(
      repo.create('org-1', { status: 'Lead Recebido', funnel: 'Outro' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(repo.update('org-1', 'lead-1', { funnel: 'Outro' })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.create).not.toHaveBeenCalled();
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });
});
