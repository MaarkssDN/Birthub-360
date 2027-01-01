import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PLAYBOOKS-46: a saída da IA do roleplay (`roleplay-ai.service`) entrava
 * crua nos dois lados — nota/interesse textuais em variante fullwidth
 * persistiam como string (a média SPIN concatenava), `isDealClosed: "false"`
 * em string é truthy e fechava o negócio simulado, réplica só-invisível
 * passava como turno válido e força/fraqueza nas duas grafias duplicava.
 * Número textual em variante vira número 0–100; booleano textual casa
 * true/false; texto livre perde só o invisível; saída sem campo obrigatório
 * real é falha explícita da IA, nunca avaliação fabricada.
 */
const invokeMock = vi.fn();
const cleanAndParseJsonMock = vi.fn();

vi.mock('../../../../lib/ai/gateway.js', () => ({
  getAiModel: () => ({ invoke: invokeMock }),
  cleanAndParseJson: (...args: unknown[]) => cleanAndParseJsonMock(...args),
  logAiUsage: vi.fn(),
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { RoleplayAiService } = await import('../roleplay-ai.service');

const persona = {
  name: 'Marina',
  role: 'Gerente de operações',
  companyProfile: 'Transportadora regional',
  difficulty: 'Difícil' as const,
  mainObjection: 'Preço',
  personality: 'Pragmática',
};

beforeEach(() => {
  vi.clearAllMocks();
  invokeMock.mockResolvedValue({ content: '{}', response_metadata: {} });
});

describe('roleplay-ai — cópia invisível/fullwidth (FIX-PLAYBOOKS-46)', () => {
  it('turno: interesse textual em variante vira número e "false" textual não fecha', async () => {
    cleanAndParseJsonMock.mockReturnValue({
      personaReply: 'Entendi\u200B, mas o preço ainda pesa.',
      currentLeadInterest: '４５,５',
      objectionRaised: '\u200B',
      coachingTip: 'Mostre o ROI\uFEFF',
      isDealClosed: 'ｆａｌｓｅ',
      isDealLost: 'false',
    });
    const result = await new RoleplayAiService().simulateCustomerResponse({
      persona,
      history: [{ sender: 'ｕｓｅｒ' as 'user', text: 'Oi' }],
      userMessage: 'Temos desconto.',
    });
    expect(result.personaReply).toBe('Entendi, mas o preço ainda pesa.');
    expect(result.currentLeadInterest).toBe(45.5);
    expect(result.objectionRaised).toBeUndefined();
    expect(result.coachingTip).toBe('Mostre o ROI');
    expect(result.isDealClosed).toBe(false);
    expect(result.isDealLost).toBe(false);
    const human = invokeMock.mock.calls[0][0][1].content as string;
    expect(human).toContain('Vendedor: Oi');
  });

  it('turno: réplica só-invisível é falha explícita, não turno válido', async () => {
    cleanAndParseJsonMock.mockReturnValue({
      personaReply: '\u200B\uFEFF',
      currentLeadInterest: 50,
      isDealClosed: false,
      isDealLost: false,
    });
    await expect(
      new RoleplayAiService().simulateCustomerResponse({
        persona,
        history: [],
        userMessage: 'Oi',
      }),
    ).rejects.toThrow();
  });

  it('avaliação: notas textuais em variante viram números e listas deduplicam', async () => {
    cleanAndParseJsonMock.mockReturnValue({
      overallScore: '８５',
      strengths: ['Escuta ativa', 'Ｅｓｃｕｔａ ａｔｉｖａ', '\u200B'],
      weaknesses: ['CTA fraco'],
      objectionHandlingScore: '70',
      clarityScore: 90,
      closingAttemptScore: '６０',
      actionableFeedback: 'Feche com próximo passo\u200B.',
    });
    const result = await new RoleplayAiService().evaluateSession(persona, []);
    expect(result.overallScore).toBe(85);
    expect(result.objectionHandlingScore).toBe(70);
    expect(result.clarityScore).toBe(90);
    expect(result.closingAttemptScore).toBe(60);
    expect(result.strengths).toEqual(['Escuta ativa']);
    expect(result.actionableFeedback).toBe('Feche com próximo passo.');
  });

  it('avaliação: nota só-invisível é falha explícita, sem nota fabricada', async () => {
    cleanAndParseJsonMock.mockReturnValue({
      overallScore: '\u200B',
      strengths: [],
      weaknesses: [],
      objectionHandlingScore: 70,
      clarityScore: 90,
      closingAttemptScore: 60,
      actionableFeedback: 'Ok',
    });
    await expect(new RoleplayAiService().evaluateSession(persona, [])).rejects.toThrow();
  });
});
