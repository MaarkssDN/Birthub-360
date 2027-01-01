import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Item 42 (Playbook Vivo): sugestões de abordagem vencedora geradas a partir de outcomes
 * POSITIVOS reais e confirmados — nunca de um caso isolado, nunca sem owner real, nunca casando
 * dado errado quando a IA devolve formato inesperado.
 */
const pendingActionFindManyMock = vi.fn();
const leadFindManyMock = vi.fn();
const userFindManyMock = vi.fn();
const notificationCreateMock = vi.fn();
const invokeMock = vi.fn();
const getAiModelMock = vi.fn((..._args: unknown[]) => ({ invoke: invokeMock }));
const cleanAndParseJsonMock = vi.fn();
const playbookInsightFindFirstMock = vi.fn();
const playbookInsightCreateMock = vi.fn();
const playbookInsightUpdateMock = vi.fn();
const playbookInsightUpdateManyMock = vi.fn();

vi.mock('../../../../../lib/prisma.js', () => ({
  prisma: {
    aIPendingAction: { findMany: (...args: unknown[]) => pendingActionFindManyMock(...args) },
    lead: { findMany: (...args: unknown[]) => leadFindManyMock(...args) },
    user: { findMany: (...args: unknown[]) => userFindManyMock(...args) },
    playbookInsight: {
      findFirst: (...args: unknown[]) => playbookInsightFindFirstMock(...args),
      create: (...args: unknown[]) => playbookInsightCreateMock(...args),
      update: (...args: unknown[]) => playbookInsightUpdateMock(...args),
      updateMany: (...args: unknown[]) => playbookInsightUpdateManyMock(...args),
    },
  },
}));

vi.mock('../../../../../lib/ai/gateway.js', () => ({
  getAiModel: (...args: unknown[]) => getAiModelMock(...args),
  cleanAndParseJson: (...args: unknown[]) => cleanAndParseJsonMock(...args),
  logAiUsage: vi.fn(),
}));

vi.mock('../../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../notifications/notification.service.js', () => ({
  notificationService: { create: (...args: unknown[]) => notificationCreateMock(...args) },
}));

const { generateWinningPatterns, broadcastWinningPattern } = await import(
  '../livingPlaybook.service'
);

afterEach(() => {
  vi.clearAllMocks();
  pendingActionFindManyMock.mockResolvedValue([]);
  leadFindManyMock.mockResolvedValue([]);
  userFindManyMock.mockResolvedValue([]);
  notificationCreateMock.mockResolvedValue({ id: 'notif-1' });
  playbookInsightFindFirstMock.mockResolvedValue(null);
  playbookInsightCreateMock.mockResolvedValue({ id: 'insight-1' });
  playbookInsightUpdateMock.mockResolvedValue({ id: 'insight-1' });
  playbookInsightUpdateManyMock.mockResolvedValue({ count: 1 });
});

function positiveAction(leadId: string, body: string, id = `action-${leadId}`) {
  return { id, payload: { leadId, body } };
}

describe('generateWinningPatterns', () => {
  it('retorna vazio com motivo explícito quando não há outcomes positivos — nunca chama a IA', async () => {
    pendingActionFindManyMock.mockResolvedValue([]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toEqual([]);
    expect(result.emptyReason).toBeTruthy();
    expect(getAiModelMock).not.toHaveBeenCalled();
  });

  it('descarta lead sem owner real — nunca fabrica autoria', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'Oi, tudo bem?'),
      positiveAction('lead-2', 'Vi que vocês precisam de X'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: null, company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: null, company: { segment: 'Varejo' } },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toEqual([]);
    expect(getAiModelMock).not.toHaveBeenCalled();
  });

  it('exige pelo menos 2 outcomes positivos do mesmo vendedor+segmento — descarta caso isolado', async () => {
    pendingActionFindManyMock.mockResolvedValue([positiveAction('lead-1', 'Mensagem única')]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toEqual([]);
    expect(getAiModelMock).not.toHaveBeenCalled();
  });

  it('gera sugestão com evidenceCount e sourceExcerpts reais (não confia na IA para isso), creditando o vendedor certo', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'Abordagem consultiva A'),
      positiveAction('lead-2', 'Abordagem consultiva B'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes de apresentar a solução.',
        suggestedScript: 'Oi! Notei que vocês costumam enfrentar X — é algo real pra vocês hoje?',
      },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatchObject({
      sellerId: 'user-1',
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      evidenceCount: 2,
      patternTitle: 'Abertura consultiva',
      sourceExcerpts: ['Abordagem consultiva A', 'Abordagem consultiva B'],
      sourceActionIds: ['action-lead-1', 'action-lead-2'],
      insightId: 'insight-1',
    });
  });

  it('agrupa segmento com caixa/acento e owner/leadId com bordas — mesmo vendedor+segmento não fragmenta abaixo do mínimo (FIX-PLAYBOOKS-18)', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction(' lead-1 ', 'Abordagem consultiva A', 'action-1'),
      positiveAction('lead-2', 'Abordagem consultiva B', 'action-2'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: ' user-1 ', company: { segment: 'Saúde' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: ' saude ' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes de apresentar a solução.',
        suggestedScript: 'Oi! Notei que vocês costumam enfrentar X — é algo real pra vocês hoje?',
      },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(leadFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['lead-1', 'lead-2'] } }),
      }),
    );
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatchObject({
      sellerId: 'user-1',
      sellerName: 'Maria Souza',
      segment: 'Saúde',
      evidenceCount: 2,
      sourceActionIds: ['action-1', 'action-2'],
    });
  });

  it('casa leadId/owner/segmento copiados invisível/fullwidth e ignora trecho só-invisível (FIX-PLAYBOOKS-30)', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('ｌｅａｄ-１', 'Abordagem consultiva A', 'action-1'),
      positiveAction('lead-2', 'Abordagem consultiva B', 'action-2'),
      positiveAction('lead-3', '\u200b\ufeff', 'action-3'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'ｕｓｅｒ-１', company: { segment: 'Ｓａúｄｅ' } },
      { id: 'lead-2', owner: 'user-1\u200b', company: { segment: 'saude' } },
      { id: 'lead-3', owner: 'user-1', company: { segment: 'Saúde' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes de apresentar a solução.',
        suggestedScript: 'Oi! Notei que vocês costumam enfrentar X — é algo real pra vocês hoje?',
      },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(leadFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['lead-1', 'lead-2', 'lead-3'] } }),
      }),
    );
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatchObject({
      sellerId: 'user-1',
      sellerName: 'Maria Souza',
      segment: 'Saúde',
      evidenceCount: 2,
      sourceActionIds: ['action-1', 'action-2'],
    });
  });

  it('persiste a sugestão gerada como PlaybookInsight quando não há um insight ativo equivalente', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'Abordagem consultiva A'),
      positiveAction('lead-2', 'Abordagem consultiva B'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes de apresentar a solução.',
        suggestedScript: 'Oi! Notei que vocês costumam enfrentar X — é algo real pra vocês hoje?',
      },
    ]);
    playbookInsightFindFirstMock.mockResolvedValue(null);
    playbookInsightCreateMock.mockResolvedValue({ id: 'insight-novo' });

    const result = await generateWinningPatterns('org-1');

    expect(playbookInsightFindFirstMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          sellerId: 'user-1',
          segment: 'Varejo',
          patternTitle: 'Abertura consultiva',
          status: { in: ['SUGGESTED', 'BROADCAST'] },
        }),
      }),
    );
    expect(playbookInsightCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: 'org-1',
          sellerId: 'user-1',
          segment: 'Varejo',
          patternTitle: 'Abertura consultiva',
          evidenceCount: 2,
          sourceActionIds: ['action-lead-1', 'action-lead-2'],
        }),
      }),
    );
    expect(playbookInsightUpdateMock).not.toHaveBeenCalled();
    expect(result.suggestions[0].insightId).toBe('insight-novo');
  });

  it('atualiza (nunca duplica) o PlaybookInsight já ativo para o mesmo vendedor+segmento+padrão', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'Abordagem consultiva A'),
      positiveAction('lead-2', 'Abordagem consultiva B'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes de apresentar a solução.',
        suggestedScript: 'Oi! Notei que vocês costumam enfrentar X — é algo real pra vocês hoje?',
      },
    ]);
    playbookInsightFindFirstMock.mockResolvedValue({ id: 'insight-existente' });
    playbookInsightUpdateMock.mockResolvedValue({ id: 'insight-existente' });

    const result = await generateWinningPatterns('org-1');

    expect(playbookInsightCreateMock).not.toHaveBeenCalled();
    expect(playbookInsightUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'insight-existente' },
        data: expect.objectContaining({ evidenceCount: 2 }),
      }),
    );
    expect(result.suggestions[0].insightId).toBe('insight-existente');
  });

  it('não deixa uma falha ao persistir o PlaybookInsight derrubar a geração da sugestão', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'Abordagem consultiva A'),
      positiveAction('lead-2', 'Abordagem consultiva B'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes de apresentar a solução.',
        suggestedScript: 'Oi! Notei que vocês costumam enfrentar X — é algo real pra vocês hoje?',
      },
    ]);
    playbookInsightFindFirstMock.mockRejectedValue(new Error('banco fora do ar'));

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0].insightId).toBeNull();
  });

  it('descarta a rodada quando a IA devolve array de tamanho diferente do número de grupos — nunca casa dado errado', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'A'),
      positiveAction('lead-2', 'B'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    invokeMock.mockResolvedValue({
      content: 'x',
      response_metadata: { model: 'm', tokenUsage: {} },
    });
    cleanAndParseJsonMock.mockReturnValue([]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toEqual([]);
    expect(result.emptyReason).toBeTruthy();
  });

  it('retorna vazio com motivo explícito quando a chamada de IA falha', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      positiveAction('lead-1', 'A'),
      positiveAction('lead-2', 'B'),
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    invokeMock.mockRejectedValue(new Error('orçamento de IA excedido'));

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toEqual([]);
    expect(result.emptyReason).toBeTruthy();
  });
});

describe('broadcastWinningPattern', () => {
  it('cria uma notificação de sucesso creditando o vendedor de origem', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-1' });

    const result = await broadcastWinningPattern('org-1', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi! Notei que vocês...',
    });

    expect(result).toEqual({ id: 'notif-1' });
    expect(notificationCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        kind: 'Sucesso',
        title: expect.stringContaining('Abertura consultiva'),
        body: expect.stringContaining('Maria Souza'),
      }),
    );
    expect(playbookInsightUpdateManyMock).not.toHaveBeenCalled();
  });

  it('marca o PlaybookInsight como BROADCAST quando insightId é informado, sem impedir a notificação', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-2' });
    playbookInsightUpdateMock.mockResolvedValue({ id: 'insight-1' });
    playbookInsightUpdateManyMock.mockResolvedValue({ count: 1 });

    const result = await broadcastWinningPattern(
      'org-1',
      {
        sellerName: 'Maria Souza',
        segment: 'Varejo',
        patternTitle: 'Abertura consultiva',
        suggestedScript: 'Oi! Notei que vocês...',
        insightId: 'insight-1',
      },
      'user-gestor-1',
    );

    expect(result).toEqual({ id: 'notif-2' });
    expect(playbookInsightUpdateManyMock).toHaveBeenCalledWith({
      where: { id: 'insight-1', organizationId: 'org-1' },
      data: expect.objectContaining({ status: 'BROADCAST', broadcastBy: 'user-gestor-1' }),
    });
  });

  it('não desfaz a notificação já criada quando a atualização do PlaybookInsight falha', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-3' });
    playbookInsightUpdateManyMock.mockRejectedValue(new Error('banco fora do ar'));

    const result = await broadcastWinningPattern('org-1', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi! Notei que vocês...',
      insightId: 'insight-1',
    });

    expect(result).toEqual({ id: 'notif-3' });
  });

  it('escopa o insight ao tenant e apara bordas: id de outra org não casa e só-espaços é ausente', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-4' });
    playbookInsightUpdateManyMock.mockResolvedValue({ count: 0 });

    const result = await broadcastWinningPattern('org-1', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi! Notei que vocês...',
      insightId: '  insight-de-outra-org  ',
    });

    expect(result).toEqual({ id: 'notif-4' });
    expect(playbookInsightUpdateManyMock).toHaveBeenCalledWith({
      where: { id: 'insight-de-outra-org', organizationId: 'org-1' },
      data: expect.objectContaining({ status: 'BROADCAST' }),
    });
    expect(playbookInsightUpdateMock).not.toHaveBeenCalled();

    playbookInsightUpdateManyMock.mockClear();
    await broadcastWinningPattern('org-1', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi! Notei que vocês...',
      insightId: '   ',
    });
    expect(playbookInsightUpdateManyMock).not.toHaveBeenCalled();
  });

  it('casa insightId copiado invisível/fullwidth e só-invisível é ausente (FIX-PLAYBOOKS-30)', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-5' });

    await broadcastWinningPattern('org-1', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi! Notei que vocês...',
      insightId: 'ｉｎｓｉｇｈｔ-１\ufeff',
    });
    expect(playbookInsightUpdateManyMock).toHaveBeenCalledWith({
      where: { id: 'insight-1', organizationId: 'org-1' },
      data: expect.objectContaining({ status: 'BROADCAST' }),
    });

    playbookInsightUpdateManyMock.mockClear();
    await broadcastWinningPattern('org-1', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi! Notei que vocês...',
      insightId: '\u200b\ufeff',
    });
    expect(playbookInsightUpdateManyMock).not.toHaveBeenCalled();
  });
});

describe('FIX-PLAYBOOKS-33 — tenant/rótulo copiado invisível/fullwidth', () => {
  it('geração casa tenant copiado e só-invisível não consulta fantasma nem chama IA', async () => {
    pendingActionFindManyMock.mockResolvedValue([]);

    await generateWinningPatterns('ｏｒｇ-１\u200b');
    expect(pendingActionFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1' }) }),
    );

    pendingActionFindManyMock.mockClear();
    const result = await generateWinningPatterns('\u200b\ufeff');
    expect(result.suggestions).toEqual([]);
    expect(result.emptyReason).toBeTruthy();
    expect(pendingActionFindManyMock).not.toHaveBeenCalled();
    expect(getAiModelMock).not.toHaveBeenCalled();
  });

  it('broadcast casa tenant/vendedor/segmento/título/ator copiados e só-invisível não anuncia', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-6' });

    const result = await broadcastWinningPattern(
      'ｏｒｇ-１\ufeff',
      {
        sellerName: 'Ｍａｒｉａ Souza\u200b',
        segment: 'Ｖａｒｅｊｏ',
        patternTitle: 'Ａｂｅｒｔｕｒａ consultiva',
        suggestedScript: 'Oi! Notei que vocês...',
        insightId: 'ｉｎｓｉｇｈｔ-１',
      },
      'ｕｓｅｒ-gestor-１\u200b',
    );

    expect(result).toEqual({ id: 'notif-6' });
    expect(notificationCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        title: expect.stringContaining('Abertura consultiva'),
        body: expect.stringContaining('Maria Souza'),
      }),
    );
    expect(notificationCreateMock.mock.calls[0][0].body).toContain('"Varejo"');
    expect(playbookInsightUpdateManyMock).toHaveBeenCalledWith({
      where: { id: 'insight-1', organizationId: 'org-1' },
      data: expect.objectContaining({ status: 'BROADCAST', broadcastBy: 'user-gestor-1' }),
    });

    notificationCreateMock.mockClear();
    const ghost = await broadcastWinningPattern('\u200b\ufeff', {
      sellerName: 'Maria Souza',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi!',
    });
    const blankLabel = await broadcastWinningPattern('org-1', {
      sellerName: '\u200b',
      segment: 'Varejo',
      patternTitle: 'Abertura consultiva',
      suggestedScript: 'Oi!',
    });
    expect(ghost).toBeNull();
    expect(blankLabel).toBeNull();
    expect(notificationCreateMock).not.toHaveBeenCalled();
  });
});
