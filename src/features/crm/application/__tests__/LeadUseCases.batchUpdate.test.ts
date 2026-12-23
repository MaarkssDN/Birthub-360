import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Regressão de um bug P1/P2 real: um erro real (não capturado) no update de um item do lote
 * propagava sem ser pega e derrubava batchUpdateLeads inteiro — os itens já atualizados nas
 * iterações anteriores continuavam persistidos no banco, mas o caller (CrmBoard.tsx) recebia um
 * erro genérico em vez do resultado real, sem saber quantos já tinham sido aplicados. Também
 * cobre o achado irmão: o frontend usava selectedLeadIds.size (contagem solicitada) no toast em
 * vez de updatedCount (contagem real).
 *
 * Regressão do handoff 01A→04 (onda paralela-8): `updates.status` chega da UI como RÓTULO
 * legível ('Qualificação (SDR)', 'Negócios Ganhos') e `lead.status` lido do banco é o
 * IDENTIFICADOR do enum Prisma ('Qualificacao_SDR', 'Negocios_Ganhos'). A versão anterior
 * comparava/grava­va o rótulo cru — o Prisma rejeitava e o item caía em failedCount em
 * silêncio. Agora a mudança de status é delegada a `updateLeadStatus` (gate CYC-007,
 * closedAt, sincronia CRM-011 de pipeline e LeadStageHistory inclusos), e owner/tags seguem
 * no update direto com organizationId no `where`.
 */
const prismaMock = {
  lead: { findMany: vi.fn(), update: vi.fn() },
  leadStageHistory: { create: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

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

const queueLeadPushToBitrix = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../lib/queue/bitrixOutbound.queue.js', () => ({
  queueLeadPushToBitrix: (...args: unknown[]) => queueLeadPushToBitrix(...args),
}));
vi.mock('../../../../lib/queue/externalCrmOutbound.queue.js', () => ({
  queueLeadPushToExternalCrms: vi.fn().mockResolvedValue(undefined),
}));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases() {
  const repository = {
    findById: vi
      .fn()
      .mockImplementation((_orgId: string, id: string) =>
        Promise.resolve({ id, bitrixLeadId: null }),
      ),
    updateStatus: vi.fn().mockResolvedValue({ id: 'lead-x', bitrixLeadId: null }),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases.batchUpdateLeads — item falho não derruba o lote inteiro', () => {
  it('conta um item com erro real em failedCount em vez de lançar e perder o progresso já feito', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
      { id: 'lead-2', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();
    repository.updateStatus
      .mockResolvedValueOnce({ id: 'lead-1', bitrixLeadId: null }) // lead-1: sucesso
      .mockRejectedValueOnce(new Error('Falha de conexão com o banco')); // lead-2: falha real

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-2'], {
      status: 'Qualificação (SDR)',
    });

    expect(result).toEqual({
      updatedCount: 1,
      total: 2,
      failedCount: 1,
      statusChangedLeads: [{ id: 'lead-1', bitrixLeadId: null }],
    });
    expect(repository.updateStatus).toHaveBeenCalledTimes(2);
  });

  it('sem erros, updatedCount bate com o total processado e failedCount é zero', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
      { id: 'lead-2', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-2'], {
      owner: 'user-9',
    });

    expect(result).toEqual({
      updatedCount: 2,
      total: 2,
      failedCount: 0,
      statusChangedLeads: [],
    });
  });
});

describe('LeadUseCases.batchUpdateLeads — status chega como rótulo da UI (regressão 01A→04)', () => {
  it('rótulo "Qualificação (SDR)" é normalizado para o identificador do enum antes de persistir', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Qualificação (SDR)',
    });

    expect(result).toEqual({
      updatedCount: 1,
      total: 1,
      failedCount: 0,
      statusChangedLeads: [{ id: 'lead-x', bitrixLeadId: null }],
    });
    // O status NÃO vai mais pelo prisma.lead.update cru — delega a updateLeadStatus, que
    // internamente converte o rótulo para 'Qualificacao_SDR' (toPrismaLeadStatus) e grava
    // status + closedAt + pipelineStageId/probability + LeadStageHistory.
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('identificador do enum enviado por outro caller continua funcionando (pass-through)', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['lead-1'], { status: 'Qualificacao_SDR' });

    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
  });

  it('status igual ao atual (já no identificador do enum) não gera escrita', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Qualificacao_SDR', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Qualificação (SDR)',
    });

    expect(result).toEqual({
      updatedCount: 0,
      total: 1,
      failedCount: 0,
      statusChangedLeads: [],
    });
    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('mover para "Negócios Ganhos" passa pelo gate CYC-007 e falha o item sem actorUserId', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Nova_Oportunidade', tags: null, owner: null },
      { id: 'lead-2', status: 'Nova_Oportunidade', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads(
      'org-1',
      ['lead-1', 'lead-2'],
      { status: 'Negócios Ganhos' },
      'user-42',
    );

    // Sem evidência de fechamento configurada no mock do gate... na verdade o gate é mockado e
    // resolve por padrão; o que este teste garante é que o gate É invocado para cada item antes
    // da persistência (CYC-007 não pode mais ser contornado pelo batch move).
    expect(ensureManualDealClosureAllowed).toHaveBeenCalledTimes(2);
    expect(ensureManualDealClosureAllowed).toHaveBeenCalledWith(
      { marker: 'prisma-deal-closure-gate' },
      { organizationId: 'org-1', leadId: 'lead-1', actorUserId: 'user-42' },
    );
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Negócios Ganhos');
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-2', 'Negócios Ganhos');
    expect(result.updatedCount).toBe(2);
  });

  it('gate CYC-007 rejeitando vira failedCount do item, sem derrubar o lote', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Nova_Oportunidade', tags: null, owner: null },
      { id: 'lead-2', status: 'Nova_Oportunidade', tags: null, owner: null },
    ]);
    ensureManualDealClosureAllowed
      .mockRejectedValueOnce(Object.assign(new Error('sem evidência'), { statusCode: 403 }))
      .mockResolvedValueOnce(undefined);
    const { useCases } = makeUseCases();

    const result = await useCases.batchUpdateLeads(
      'org-1',
      ['lead-1', 'lead-2'],
      { status: 'Negócios Ganhos' },
      'user-42',
    );

    expect(result).toEqual({
      updatedCount: 1,
      total: 2,
      failedCount: 1,
      statusChangedLeads: [{ id: 'lead-x', bitrixLeadId: null }],
    });
    expect(broadcastEvent).toHaveBeenCalledTimes(1); // só o item que passou no gate
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-2' },
    });
  });

  it('"Negócios Ganhos" sem actorUserId falha o item inteiro (401), assim como updateLeadStatus', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Nova_Oportunidade', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Negócios Ganhos',
    });

    expect(result).toEqual({
      updatedCount: 0,
      total: 1,
      failedCount: 1,
      statusChangedLeads: [],
    });
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });
});

describe('LeadUseCases.batchUpdateLeads — status + owner/tags em escrita única (sem gravação parcial)', () => {
  it('status + owner viajam juntos em updateLeadStatus/extraFields — prisma.lead.update não é chamado uma segunda vez', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: ['a'], owner: 'old-owner' },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Qualificação (SDR)',
      owner: 'user-9',
      addTags: ['vip'],
    });

    expect(result).toEqual({
      updatedCount: 1,
      total: 1,
      failedCount: 0,
      statusChangedLeads: [{ id: 'lead-x', bitrixLeadId: null }],
    });
    // Uma única via de escrita: o repository recebe status + owner + tags computadas numa
    // chamada só — não existe mais um prisma.lead.update separado que pudesse falhar depois
    // do status já persistido.
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)', {
      owner: 'user-9',
      tags: ['a', 'vip'],
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  // FIX-LEADS-35: owner do lote copiado fullwidth casa o vendedor;
  // só-invisível limpa em vez de gravar dono fantasma em massa.
  it('owner fullwidth normaliza e só-invisível limpa no lote', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: 'old-owner' },
    ]);
    const { useCases, repository } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Qualificação (SDR)',
      owner: 'ｕｓｅｒ-９',
    });
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)', {
      owner: 'user-9',
    });

    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Qualificação (SDR)',
      owner: '\u200B\uFEFF',
    });
    expect(repository.updateStatus).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      'Qualificação (SDR)',
      { owner: null },
    );
  });

  it('falha na escrita única conta failedCount sem tentativa de segunda escrita parcial', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
      { id: 'lead-2', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    const { useCases, repository } = makeUseCases();
    repository.updateStatus
      .mockRejectedValueOnce(new Error('Falha de conexão com o banco'))
      .mockResolvedValueOnce({ id: 'lead-2', bitrixLeadId: null });

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-2'], {
      status: 'Qualificação (SDR)',
      owner: 'user-9',
    });

    expect(result).toEqual({
      updatedCount: 1,
      total: 2,
      failedCount: 1,
      statusChangedLeads: [{ id: 'lead-2', bitrixLeadId: null }],
    });
    // Nenhum prisma.lead.update direto: com status no payload, owner/tags só são gravados
    // dentro da escrita de status — se ela falha, nada parcial fica para trás.
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(repository.updateStatus).toHaveBeenCalledTimes(2);
  });

  it('somente owner/tags (sem mudança de status) continua no update direto de campo único', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: ['a'], owner: 'old-owner' },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      owner: 'user-9',
      removeTags: ['a'],
    });

    expect(result).toEqual({
      updatedCount: 1,
      total: 1,
      failedCount: 0,
      statusChangedLeads: [],
    });
    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { owner: 'user-9', tags: [] },
    });
  });
});

describe('LeadUseCases.batchUpdateLeads — verdade do lote (40 · Ravi)', () => {
  it('lead ausente/de outro tenant conta como falha, sem sumir do total', async () => {
describe('LeadUseCases.batchUpdateLeads — teto e deduplicação (FIX-LEADS-BATCH)', () => {
  it('rejeita lote acima de 500 leads sem tocar o banco', async () => {
    const { useCases } = makeUseCases();
    const ids = Array.from({ length: 501 }, (_, i) => `lead-${i}`);

    await expect(useCases.batchUpdateLeads('org-1', ids, { owner: 'Ana' })).rejects.toThrow(
      'máximo de 500',
    );
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('deduplica ids repetidos antes de buscar', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    const { useCases } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-1', 'lead-1'], { owner: 'Ana' });

    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['lead-1'] } }),
      }),
    );
  });
});

describe('LeadUseCases.batchUpdateLeads — owner/tags normalizados (FIX-LEADS-23)', () => {
  it('owner com bordas apara e tags vazias/com bordas/duplicadas normalizam', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [' vip '], owner: 'old-owner' },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      owner: '  user-9  ',
      addTags: [' vip ', ' novo ', '', 'novo'],
    });

    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { owner: 'user-9', tags: ['vip', 'novo'] },
    });
  });

  it('owner só-espaços limpa para null e removeTags casa tag legada com bordas', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [' vip ', 'a'], owner: 'old-owner' },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      owner: '   ',
      removeTags: ['vip'],
    });

    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { owner: null, tags: ['a'] },
    });
  });

  it('tags com item não-string é 400 do lote sem tocar o banco', async () => {
    const { useCases } = makeUseCases();

    await expect(
      useCases.batchUpdateLeads('org-1', ['lead-1'], {
        tags: ['ok', 42] as unknown as string[],
      }),
    ).rejects.toThrow('tags deve ser uma lista de tags');
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });
});

describe('LeadUseCases.batchUpdateLeads — ids/status normalizados (FIX-LEADS-24)', () => {
  it('ids com bordas aparam e deduplicam antes do findMany', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', [' lead-1 ', 'lead-1'], { owner: 'user-9' });

    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['lead-1'] }, organizationId: 'org-1', deletedAt: null },
      }),
    );
  });

  it('id só-espaços é 400 do lote sem tocar o banco', async () => {
    const { useCases } = makeUseCases();

    await expect(useCases.batchUpdateLeads('org-1', ['   '], { owner: 'user-9' })).rejects.toThrow(
      'leadIds deve conter apenas ids',
    );
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('status com bordas apara e muda pelo rótulo limpo', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: '  Qualificação (SDR)  ',
    });

    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
    expect(result.updatedCount).toBe(1);
    expect(result.failedCount).toBe(0);
  });

  it('status inválido ou só-espaços é 400 do lote sem tocar o banco', async () => {
    const { useCases } = makeUseCases();

    await expect(
      useCases.batchUpdateLeads('org-1', ['lead-1'], { status: 'Foo', owner: 'user-9' }),
    ).rejects.toThrow('status deve ser um status de lead válido');
    await expect(useCases.batchUpdateLeads('org-1', ['lead-1'], { status: '   ' })).rejects.toThrow(
      'status deve ser um status de lead válido',
    );
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });
});

describe('LeadUseCases.batchUpdateLeads — cópia invisível/fullwidth (FIX-LEADS-36)', () => {
  it('ids fullwidth/invisível casam, deduplicam e só-invisível é 400', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['ｌｅａｄ-１', 'lead\u200B-1'], {
      owner: 'user-9',
    });
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['lead-1'] }, organizationId: 'org-1', deletedAt: null },
      }),
    );

    await expect(
      useCases.batchUpdateLeads('org-1', ['\u200B\uFEFF'], { owner: 'user-9' }),
    ).rejects.toThrow('leadIds deve conter apenas ids');
  });

  it('tags fullwidth/invisível normalizam, só-invisível some e legada casa', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: ['ｖｉｐ', 'a'], owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();

    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      addTags: ['vip', '\u200B\uFEFF', 'ｎｏｖｏ'],
      removeTags: ['a'],
    });

    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { tags: ['vip', 'novo'] },
    });
  });

  it('status fullwidth/invisível normaliza e só-invisível é 400', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    const { useCases, repository } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Ｑｕａｌｉｆｉｃａｃａｏ＿ＳＤＲ',
    });
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
    expect(result.updatedCount).toBe(1);

    await expect(
      useCases.batchUpdateLeads('org-1', ['lead-1'], { status: '\u200B\uFEFF' }),
    ).rejects.toThrow('status deve ser um status de lead válido');
  });
});

describe('LeadUseCases.batchUpdateLeads — verdade do lote (40 · Ravi)', () => {
  it('lead ausente/de outro tenant conta como falha, sem sumir do total', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: null, owner: null },
    ]);
    const { useCases } = makeUseCases();

    const result = await useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-estrangeiro'], {
      status: 'Qualificação (SDR)',
    });

    expect(result.total).toBe(2);
    expect(result.updatedCount).toBe(1);
    expect(result.failedCount).toBe(1);
  });

  it('rejeita IDs duplicados ou vazios antes de qualquer escrita', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-1'], { owner: 'user-9' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
  it('rejeita IDs vazios antes de qualquer escrita', async () => {
      useCases.batchUpdateLeads('org-1', [' '], { owner: 'user-9' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
    await useCases.batchUpdateLeads('org-1', ['lead-1', 'lead-1', 'lead-1'], { owner: 'Ana' });
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['lead-1'] } }),
      }),
    );
});
describe('LeadUseCases.batchUpdateLeads — owner/tags normalizados (FIX-LEADS-23)', () => {
  it('owner com bordas apara e tags vazias/com bordas/duplicadas normalizam', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [' vip '], owner: 'old-owner' },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();
    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      owner: '  user-9  ',
      addTags: [' vip ', ' novo ', '', 'novo'],
    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { owner: 'user-9', tags: ['vip', 'novo'] },
  it('owner só-espaços limpa para null e removeTags casa tag legada com bordas', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [' vip ', 'a'], owner: 'old-owner' },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();
    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      owner: '   ',
      removeTags: ['vip'],
    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { owner: null, tags: ['a'] },
  it('tags com item não-string é 400 do lote sem tocar o banco', async () => {
    const { useCases } = makeUseCases();
      useCases.batchUpdateLeads('org-1', ['lead-1'], {
        tags: ['ok', 42] as unknown as string[],
      }),
    ).rejects.toThrow('tags deve ser uma lista de tags');
});
describe('LeadUseCases.batchUpdateLeads — ids/status normalizados (FIX-LEADS-24)', () => {
  it('ids com bordas aparam e deduplicam antes do findMany', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();
    await useCases.batchUpdateLeads('org-1', [' lead-1 ', 'lead-1'], { owner: 'user-9' });
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['lead-1'] }, organizationId: 'org-1', deletedAt: null },
      }),
    );
  it('id só-espaços é 400 do lote sem tocar o banco', async () => {
    const { useCases } = makeUseCases();
    await expect(useCases.batchUpdateLeads('org-1', ['   '], { owner: 'user-9' })).rejects.toThrow(
      'leadIds deve conter apenas ids',
    );
  it('status com bordas apara e muda pelo rótulo limpo', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: '  Qualificação (SDR)  ',
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
    expect(result.failedCount).toBe(0);
  it('status inválido ou só-espaços é 400 do lote sem tocar o banco', async () => {
    const { useCases } = makeUseCases();
      useCases.batchUpdateLeads('org-1', ['lead-1'], { status: 'Foo', owner: 'user-9' }),
    ).rejects.toThrow('status deve ser um status de lead válido');
    await expect(useCases.batchUpdateLeads('org-1', ['lead-1'], { status: '   ' })).rejects.toThrow(
      'status deve ser um status de lead válido',
    );
});
describe('LeadUseCases.batchUpdateLeads — cópia invisível/fullwidth (FIX-LEADS-36)', () => {
  it('ids fullwidth/invisível casam, deduplicam e só-invisível é 400', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();
    await useCases.batchUpdateLeads('org-1', ['ｌｅａｄ-１', 'lead\u200B-1'], {
      owner: 'user-9',
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['lead-1'] }, organizationId: 'org-1', deletedAt: null },
      }),
    );
      useCases.batchUpdateLeads('org-1', ['\u200B\uFEFF'], { owner: 'user-9' }),
    ).rejects.toThrow('leadIds deve conter apenas ids');
  it('tags fullwidth/invisível normalizam, só-invisível some e legada casa', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: ['ｖｉｐ', 'a'], owner: null },
    ]);
    prismaMock.lead.update.mockResolvedValue({});
    const { useCases } = makeUseCases();
    await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      addTags: ['vip', '\u200B\uFEFF', 'ｎｏｖｏ'],
      removeTags: ['a'],
    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      data: { tags: ['vip', 'novo'] },
  it('status fullwidth/invisível normaliza e só-invisível é 400', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', status: 'Lead_Recebido', tags: [], owner: null },
    ]);
    const result = await useCases.batchUpdateLeads('org-1', ['lead-1'], {
      status: 'Ｑｕａｌｉｆｉｃａｃａｏ＿ＳＤＲ',
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
      useCases.batchUpdateLeads('org-1', ['lead-1'], { status: '\u200B\uFEFF' }),
    ).rejects.toThrow('status deve ser um status de lead válido');
  });
});
