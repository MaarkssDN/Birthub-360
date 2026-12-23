import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `updateLead`/`updateLeadStatus` orquestram três coisas que não podem regredir silenciosamente:
 * 1) o gate de fechamento manual (CYC-007) é obrigatório antes de qualquer persistência quando o
 *    novo status é "Negócios Ganhos" — inclusive a exigência de `actorUserId`;
 * 2) o evento certo (`DEAL_WON`/`DEAL_LOST`) é emitido para quem está ouvindo `crmEventBus`
 *    (dashboards em tempo real, automações);
 * 3) uma mudança de status re-sincroniza o Bitrix de forma fire-and-forget (nunca deve atrasar
 *    nem derrubar a resposta ao chamador, mesmo se a sincronização falhar).
 * `ensureManualDealClosureAllowed` já tem sua própria suíte em dealClosureGate.test.ts — aqui ele
 * é mockado, testamos só a orquestração do use case.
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

// A re-sincronização é enfileirada (QUEUE-001): `queueLeadPushToBitrix` é o ponto de contato do
// use case com o Bitrix; o push em si roda num worker BullMQ, fora do escopo destes testes.
const queueLeadPushToBitrix = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../lib/queue/bitrixOutbound.queue.js', () => ({
  queueLeadPushToBitrix: (...args: unknown[]) => queueLeadPushToBitrix(...args),
}));
// Fan-out para CRMs externos: fora do escopo destes testes, mockado para não abrir conexão Redis.
vi.mock('../../../../lib/queue/externalCrmOutbound.queue.js', () => ({
  queueLeadPushToExternalCrms: vi.fn().mockResolvedValue(undefined),
}));

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../../../../lib/logger.js', () => ({ logger }));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases(overrides: Record<string, unknown> = {}) {
  const repository = {
    findById: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    updateStatus: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    ...overrides,
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

// Espera a promise fire-and-forget do sync com Bitrix "assentar" antes de checar os mocks —
// syncStatusChangeToBitrix não é aguardado pelo use case de propósito (ver comentário no código).
const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases.updateLead', () => {
  it('rejeita com 404 se o lead não pertencer ao tenant antes de chamar o gate CYC-007', async () => {
    const { useCases } = makeUseCases({
      findById: vi.fn().mockResolvedValue(null),
    });

    await expect(
      useCases.updateLead('org-1', 'lead-estrangeiro', { status: 'Negócios Ganhos' }, 'user-42'),
    ).rejects.toMatchObject({ statusCode: 404 });

    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
  });

  it('rejeita fechar negócio (Negócios Ganhos) sem actorUserId, sem chamar o gate nem persistir', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.updateLead('org-1', 'lead-1', { status: 'Negócios Ganhos' }),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('com actorUserId, passa pelo gate antes de persistir e emite DEAL_WON', async () => {
    const { useCases, repository } = makeUseCases({
      update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    });

    await useCases.updateLead('org-1', 'lead-1', { status: 'Negócios Ganhos' }, 'user-42');

    expect(ensureManualDealClosureAllowed).toHaveBeenCalledWith(
      { marker: 'prisma-deal-closure-gate' },
      { organizationId: 'org-1', leadId: 'lead-1', actorUserId: 'user-42' },
    );
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      status: 'Negócios Ganhos',
    });
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1' },
    });
  });

  it('se o gate rejeitar, não persiste a mudança de status', async () => {
    ensureManualDealClosureAllowed.mockRejectedValueOnce(
      Object.assign(new Error('untrusted-trigger'), { statusCode: 403 }),
    );
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.updateLead('org-1', 'lead-1', { status: 'Negócios Ganhos' }, 'ai-agente'),
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(repository.update).not.toHaveBeenCalled();
    expect(broadcastEvent).not.toHaveBeenCalled();
  });

  it.each(['Negócios Perdidos', 'Lead Desqualificado'] as const)(
    'emite DEAL_LOST para status "%s" (perdido/desqualificado, case-insensitive por substring)',
    async (status) => {
      const { useCases } = makeUseCases();

      await useCases.updateLead('org-1', 'lead-1', { status });

      expect(broadcastEvent).toHaveBeenCalledWith({
        type: 'DEAL_LOST',
        organizationId: 'org-1',
        payload: { leadId: 'lead-1' },
      });
    },
  );

  // FIX-LEADS-28: numéricos crus fora da rota zod (tool de IA) não gravam
  // amount negativo/NaN, probability fora de 0–100 nem score fora do Int32.
  it('numérico inválido é 400 sem persistir; null limpa e válido grava', async () => {
    const { useCases, repository } = makeUseCases();
    for (const data of [
      { amount: -1 },
      { amount: Number.NaN },
      { probability: 101 },
      { probability: 50.5 },
      { score: 2147483648 },
      { amount: '1000' },
    ]) {
      await expect(useCases.updateLead('org-1', 'lead-1', data as never)).rejects.toMatchObject({
        statusCode: 400,
      });
    }
    expect(repository.update).not.toHaveBeenCalled();

    await useCases.updateLead('org-1', 'lead-1', { amount: null, probability: 80 });
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      amount: null,
      probability: 80,
    });
  });

  // FIX-LEADS-29: owner/refs crus fora da rota zod não gravam dono
  // fantasma nem ref vazia/com bordas (FK 500 / vínculo não encontrado).
  it('owner/refs com bordas são aparados, vazios viram null, tipo errado é 400', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead('org-1', 'lead-1', {
      owner: '  user-9  ',
      companyId: ' company-1 ',
      contactId: '',
      pipelineId: '   ',
      pipelineStageId: null,
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      owner: 'user-9',
      companyId: 'company-1',
      contactId: null,
      pipelineId: null,
      pipelineStageId: null,
    });

    await expect(
      useCases.updateLead('org-1', 'lead-1', { owner: 42 } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { companyId: 'x'.repeat(129) } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).toHaveBeenCalledTimes(1);
  });

  // FIX-LEADS-35: owner/refs copiados com invisível/fullwidth fora da
  // rota zod normalizam igual ao leadSchema; só-invisível limpa o vínculo.
  it('owner/refs invisível/fullwidth são normalizados, só-invisível vira null', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead('org-1', 'lead-1', {
      owner: '\u200B\uFEFF',
      companyId: 'ｃｏｍｐａｎｙ-１',
      contactId: 'contato\u200B-1',
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      owner: null,
      companyId: 'company-1',
      contactId: 'contato-1',
    });
  });

  // FIX-LEADS-37: enums/texto/moeda/datas/lossReason copiados com
  // invisível/fullwidth fora da rota zod normalizam igual ao leadSchema;
  // só-invisível vira null nos anuláveis, sem fantasma nem 400 falso.
  it('campos máquina/texto invisível/fullwidth são normalizados fora do zod', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead('org-1', 'lead-1', {
      temperature: 'Ｑｕｅｎｔｅ',
      funnel: 'Ｎｅｇｏｃｉｏ',
      pic: 'PIC2_Risco\u200B',
      source: ' Ｓｉｔｅ\u200B ',
      channel: '\u200B\uFEFF',
      title: ' Proposta\u200B Ana ',
      currency: 'ｂｒｌ',
      lossReason: '\u200B\uFEFF',
      expectedCloseAt: '２０２７-０１-１５',
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      temperature: 'Quente',
      funnel: 'Negocio',
      pic: 'PIC2_Risco',
      source: 'Site',
      channel: null,
      title: 'Proposta Ana',
      currency: 'BRL',
      lossReason: null,
      expectedCloseAt: new Date('2027-01-15'),
    });
  });

  // FIX-LEADS-30: enums crus fora da rota zod não viram 500 de enum no
  // Prisma; borda apara, inválido é 400 sem gravar, null limpa.
  it('temperature/funnel/pic com bordas são aparados, inválidos são 400', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead('org-1', 'lead-1', {
      temperature: ' Morno ',
      funnel: ' Negocio ',
      pic: ' PIC2_Risco ',
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      temperature: 'Morno',
      funnel: 'Negocio',
      pic: 'PIC2_Risco',
    });

    await expect(
      useCases.updateLead('org-1', 'lead-1', { temperature: 'Gelado' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { funnel: 'Negócio' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { pic: 'PIC9' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { funnel: null } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).toHaveBeenCalledTimes(1);

    await useCases.updateLead('org-1', 'lead-1', { temperature: null, pic: null });
    expect(repository.update).toHaveBeenLastCalledWith('org-1', 'lead-1', {
      temperature: null,
      pic: null,
    });
  });

  // FIX-LEADS-31: texto cru fora da rota zod não fragmenta moeda nem
  // derruba a escrita; borda apara, vazio limpa, inválido é 400.
  it('source/channel/title/currency com bordas são normalizados, inválidos são 400', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead('org-1', 'lead-1', {
      source: ' Indicação ',
      channel: '   ',
      title: ' Expansão frota ',
      currency: ' usd ',
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      source: 'Indicação',
      channel: null,
      title: 'Expansão frota',
      currency: 'USD',
    });

    await expect(
      useCases.updateLead('org-1', 'lead-1', { currency: null } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { currency: 'REAL' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { title: 'x'.repeat(181) } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { source: 42 } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).toHaveBeenCalledTimes(1);

    await useCases.updateLead('org-1', 'lead-1', { source: null, title: null });
    expect(repository.update).toHaveBeenLastCalledWith('org-1', 'lead-1', {
      source: null,
      title: null,
    });
  });

  // FIX-LEADS-32: campo fora do leadSchema não grava por spread (closedAt
  // sem gate, bitrixLeadId forjado) nem vira 500; extras da mesa e campos
  // restantes do schema são validados/normalizados.
  it('campo fora da allowlist é 400, extras da mesa e JSON/data são validados', async () => {
    const { useCases, repository } = makeUseCases();
    const lastInteraction = new Date('2026-12-19T12:00:00.000Z');
    await useCases.updateLead('org-1', 'lead-1', {
      lastInteraction,
      nextAction: '2026-12-20T12:00:00.000Z',
      lossReason: ' Preço ',
      expectedCloseAt: ' 2027-01-15 ',
      customFields: { timezone: 'America/Sao_Paulo' },
      qualification: { dorPrincipal: 'Frete' },
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      lastInteraction,
      nextAction: new Date('2026-12-20T12:00:00.000Z'),
      lossReason: 'Preço',
      expectedCloseAt: new Date('2027-01-15'),
      customFields: { timezone: 'America/Sao_Paulo' },
      qualification: { dorPrincipal: 'Frete' },
    });

    await expect(
      useCases.updateLead('org-1', 'lead-1', { closedAt: new Date() } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { bitrixLeadId: 'bx-forjado' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { campoInventado: 1 } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { expectedCloseAt: 0 } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { customFields: ['x'] } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLead('org-1', 'lead-1', { qualification: 'texto' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).toHaveBeenCalledTimes(1);

    await useCases.updateLead('org-1', 'lead-1', {
      expectedCloseAt: '',
      customFields: null,
      qualification: null,
      lossReason: '  ',
    } as never);
    expect(repository.update).toHaveBeenLastCalledWith('org-1', 'lead-1', {
      expectedCloseAt: null,
      customFields: null,
      qualification: null,
      lossReason: null,
    });
  });

  it('não emite nenhum evento quando o update não muda o status', async () => {
    const { useCases } = makeUseCases();

    await useCases.updateLead('org-1', 'lead-1', { temperature: 'Quente' });

    expect(broadcastEvent).not.toHaveBeenCalled();
  });

  it('dispara re-sincronização com o Bitrix quando o status muda e o lead já tem bitrixLeadId', async () => {
    const { useCases } = makeUseCases({
      update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: 'bx-99' }),
    });

    await useCases.updateLead('org-1', 'lead-1', { status: 'Reunião Agendada' });
    await flushMicrotasks();

    expect(queueLeadPushToBitrix).toHaveBeenCalledWith('org-1', 'lead-1');
  });

  it('não tenta sincronizar com o Bitrix quando o lead nunca foi exportado (bitrixLeadId nulo)', async () => {
    const { useCases } = makeUseCases({
      update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    });

    await useCases.updateLead('org-1', 'lead-1', { status: 'Reunião Agendada' });
    await flushMicrotasks();

    expect(queueLeadPushToBitrix).not.toHaveBeenCalled();
  });

  it('uma falha na re-sincronização com o Bitrix é logada, nunca propagada ao chamador', async () => {
    queueLeadPushToBitrix.mockRejectedValueOnce(new Error('Bitrix indisponível'));
    const { useCases } = makeUseCases({
      update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: 'bx-99' }),
    });

    await expect(
      useCases.updateLead('org-1', 'lead-1', { status: 'Reunião Agendada' }),
    ).resolves.toMatchObject({ id: 'lead-1' });
    await flushMicrotasks();

    expect(logger.warn).toHaveBeenCalled();
  });
});

describe('LeadUseCases.updateLeadStatus', () => {
  it('rejeita com 404 se o lead não pertencer ao tenant antes de chamar o gate CYC-007', async () => {
    const { useCases, repository } = makeUseCases({
      findById: vi.fn().mockResolvedValue(null),
    });

    await expect(
      useCases.updateLeadStatus('org-1', 'lead-estrangeiro', 'Negócios Ganhos', 'user-42'),
    ).rejects.toMatchObject({ statusCode: 404 });

    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });

  it('rejeita fechar negócio sem actorUserId, sem chamar updateStatus', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.updateLeadStatus('org-1', 'lead-1', 'Negócios Ganhos'),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(repository.updateStatus).not.toHaveBeenCalled();
  });

  it('com actorUserId válido, passa pelo gate, persiste via updateStatus e emite DEAL_WON', async () => {
    const { useCases, repository } = makeUseCases({
      updateStatus: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    });

    await useCases.updateLeadStatus('org-1', 'lead-1', 'Negócios Ganhos', 'user-42');

    expect(ensureManualDealClosureAllowed).toHaveBeenCalledWith(
      { marker: 'prisma-deal-closure-gate' },
      { organizationId: 'org-1', leadId: 'lead-1', actorUserId: 'user-42' },
    );
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Negócios Ganhos');
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1' },
    });
  });

  it('emite DEAL_LOST quando o novo status indica perda/desqualificação', async () => {
    const { useCases } = makeUseCases();

    await useCases.updateLeadStatus('org-1', 'lead-1', 'Negócios Perdidos');

    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_LOST',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1' },
    });
  });

  it('sempre tenta re-sincronizar com o Bitrix após mudança de etapa (independente do tipo de status)', async () => {
    const { useCases } = makeUseCases({
      updateStatus: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: 'bx-1' }),
    });

    await useCases.updateLeadStatus('org-1', 'lead-1', 'Cadência Iniciada');
    await flushMicrotasks();

    expect(queueLeadPushToBitrix).toHaveBeenCalledWith('org-1', 'lead-1');
  });

  it('identificador comum é convertido ao rótulo antes de persistir', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificacao_SDR');
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
  });

  it('já ganho: retry não duplica gate, escrita nem DEAL_WON', async () => {
    const existing = { id: 'lead-1', bitrixLeadId: null, status: 'Negócios Ganhos' };
    const { useCases, repository } = makeUseCases({
      findById: vi.fn().mockResolvedValue(existing),
    });

    await expect(
      useCases.updateLeadStatus('org-1', 'lead-1', 'Negócios Ganhos', 'user-42'),
    ).resolves.toBe(existing);
    await expect(
      useCases.updateLead('org-1', 'lead-1', { status: 'Negócios Ganhos' }, 'user-42'),
    ).resolves.toBe(existing);

    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
    expect(broadcastEvent).not.toHaveBeenCalled();
  // FIX-LEADS-26: identificador do enum/bordas fora da rota zod (tool de IA)
  // não pode fechar negócio sem o gate nem virar 500 de enum.
  it('identificador Negocios_Ganhos sem actorUserId é 401, sem persistir', async () => {
    const { useCases, repository } = makeUseCases();
      useCases.updateLeadStatus('org-1', 'lead-1', 'Negocios_Ganhos'),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
  it('status ganho com bordas passa pelo gate e persiste o rótulo limpo', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead(
      'org-1',
      'lead-1',
      { status: '  Negócios Ganhos  ' as never },
      'user-42',
    );
    expect(ensureManualDealClosureAllowed).toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith('org-1', 'lead-1', {
      status: 'Negócios Ganhos',
  });
  it('status inválido/só-espaços é 400 sem tocar o repositório', async () => {
    const { useCases, repository } = makeUseCases();
    await expect(useCases.updateLeadStatus('org-1', 'lead-1', 'Foo')).rejects.toMatchObject({
      statusCode: 400,
    await expect(useCases.updateLeadStatus('org-1', 'lead-1', '   ')).rejects.toMatchObject({
      statusCode: 400,
  });
  it('identificador comum é convertido ao rótulo antes de persistir', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificacao_SDR');
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-1', 'Qualificação (SDR)');
  });
});
