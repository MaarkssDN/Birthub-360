import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PLAYBOOKS-36: a saída da IA dos dois geradores (objeções e Playbook
 * Vivo) entrava crua — título fullwidth/invisível gravava incasável (no Vivo,
 * ainda persistia o insight e o dedupe não casava a variante) e campo
 * só-invisível/ausente virava sugestão quebrada, aprovável só para falhar na
 * criação/broadcast. Rótulo casa a forma limpa; texto livre preserva a
 * grafia e perde só o invisível; candidato sem campo obrigatório real é
 * descartado sem derrubar os demais grupos.
 */
const leadFindManyMock = vi.fn();
const pendingActionFindManyMock = vi.fn();
const userFindManyMock = vi.fn();
const invokeMock = vi.fn();
const getAiModelMock = vi.fn((..._args: unknown[]) => ({ invoke: invokeMock }));
const cleanAndParseJsonMock = vi.fn();
const playbookInsightFindFirstMock = vi.fn();
const playbookInsightCreateMock = vi.fn();

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findMany: (...args: unknown[]) => leadFindManyMock(...args) },
    aIPendingAction: { findMany: (...args: unknown[]) => pendingActionFindManyMock(...args) },
    user: { findMany: (...args: unknown[]) => userFindManyMock(...args) },
    playbookInsight: {
      findFirst: (...args: unknown[]) => playbookInsightFindFirstMock(...args),
      create: (...args: unknown[]) => playbookInsightCreateMock(...args),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

vi.mock('../../../lib/ai/gateway.js', () => ({
  getAiModel: (...args: unknown[]) => getAiModelMock(...args),
  cleanAndParseJson: (...args: unknown[]) => cleanAndParseJsonMock(...args),
  logAiUsage: vi.fn(),
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../notifications/notification.service.js', () => ({
  notificationService: { create: vi.fn() },
}));

const { generateObjectionSuggestions } = await import(
  '../objection-matrix/application/objectionGenerator.service'
);
const { generateWinningPatterns } = await import(
  '../living-playbook/application/livingPlaybook.service'
);

afterEach(() => {
  vi.clearAllMocks();
  playbookInsightFindFirstMock.mockResolvedValue(null);
  playbookInsightCreateMock.mockResolvedValue({ id: 'insight-1' });
});

function lostLead(segment: string, persona: string, lossReason: string) {
  return { lossReason, company: { segment }, contact: { role: persona } };
}

function aiOk() {
  invokeMock.mockResolvedValue({
    content: 'x',
    response_metadata: { model: 'test-model', tokenUsage: {} },
  });
}

describe('saída da IA dos geradores (FIX-PLAYBOOKS-36)', () => {
  it('objeções: título copiado casa a forma limpa, texto livre perde só o invisível e candidato só-invisível é descartado sem derrubar o outro grupo', async () => {
    leadFindManyMock.mockResolvedValue([
      lostLead('Varejo', 'Diretor Comercial', 'Preço alto'),
      lostLead('Varejo', 'Diretor Comercial', 'Caro demais'),
      lostLead('Saúde', 'Gerente', 'Sem budget'),
      lostLead('Saúde', 'Gerente', 'Budget cortado'),
    ]);
    aiOk();
    cleanAndParseJsonMock.mockReturnValue([
      {
        objectionTitle: 'Ｐｒｅçｏ\u200b acima do orçamento',
        objectionText: 'Está caro\u200b pro nosso orçamento.',
        responseScript: 'Vamos comparar o ＴＣＯ total.',
        keyDifferentiator: 'TCO\ufeff menor em 24 meses.',
      },
      {
        objectionTitle: '\u200b\ufeff',
        objectionText: 'Sem budget.',
        responseScript: '',
        keyDifferentiator: 'Parcelamento.',
      },
    ]);

    const result = await generateObjectionSuggestions('org-1');

    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatchObject({
      segment: 'Varejo',
      objectionTitle: 'Preço acima do orçamento',
      objectionText: 'Está caro pro nosso orçamento.',
      responseScript: 'Vamos comparar o ＴＣＯ total.',
      keyDifferentiator: 'TCO menor em 24 meses.',
      evidenceCount: 2,
    });
  });

  it('objeções: tenant só-invisível não consulta fantasma nem chama a IA', async () => {
    const result = await generateObjectionSuggestions('\u200b\ufeff');

    expect(result.suggestions).toEqual([]);
    expect(result.emptyReason).toBeTruthy();
    expect(leadFindManyMock).not.toHaveBeenCalled();
    expect(getAiModelMock).not.toHaveBeenCalled();
  });

  it('Playbook Vivo: título copiado casa a forma limpa na sugestão e no insight persistido', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      { id: 'action-1', payload: { leadId: 'lead-1', body: 'Abordagem A' } },
      { id: 'action-2', payload: { leadId: 'lead-2', body: 'Abordagem B' } },
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    aiOk();
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Ａｂｅｒｔｕｒａ\u200b consultiva',
        patternDescription: 'Valida a dor\ufeff antes da solução.',
        suggestedScript: 'Oi! Vocês enfrentam Ｘ hoje?',
      },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatchObject({
      patternTitle: 'Abertura consultiva',
      patternDescription: 'Valida a dor antes da solução.',
      suggestedScript: 'Oi! Vocês enfrentam Ｘ hoje?',
      insightId: 'insight-1',
    });
    expect(playbookInsightCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ patternTitle: 'Abertura consultiva' }),
      }),
    );
  });

  it('Playbook Vivo: candidato com script só-invisível não vira sugestão nem insight persistido', async () => {
    pendingActionFindManyMock.mockResolvedValue([
      { id: 'action-1', payload: { leadId: 'lead-1', body: 'Abordagem A' } },
      { id: 'action-2', payload: { leadId: 'lead-2', body: 'Abordagem B' } },
    ]);
    leadFindManyMock.mockResolvedValue([
      { id: 'lead-1', owner: 'user-1', company: { segment: 'Varejo' } },
      { id: 'lead-2', owner: 'user-1', company: { segment: 'Varejo' } },
    ]);
    userFindManyMock.mockResolvedValue([{ id: 'user-1', name: 'Maria Souza' }]);
    aiOk();
    cleanAndParseJsonMock.mockReturnValue([
      {
        patternTitle: 'Abertura consultiva',
        patternDescription: 'Valida a dor antes da solução.',
        suggestedScript: '\u200b\ufeff',
      },
    ]);

    const result = await generateWinningPatterns('org-1');

    expect(result.suggestions).toEqual([]);
    expect(result.emptyReason).toBeTruthy();
    expect(playbookInsightCreateMock).not.toHaveBeenCalled();
  });
});
