import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-CADENCIAS-51 — saída da IA em variante de cópia (fullwidth/zero-width) não perde o sinal. */

const invoke = vi.fn();
vi.mock('../../../../../src/lib/ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../../src/lib/ai/gateway.js')>();
  return {
    ...actual,
    getAiModel: () => ({ invoke: (...args: unknown[]) => invoke(...args) }),
    logAiUsage: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const { emailIntentClassifier } =
  await import('../../../../../src/features/cadence/infra/emailIntentClassifier');

function aiResponse(content: string) {
  return {
    content,
    response_metadata: {
      model: 'local-llama3',
      tokenUsage: { totalTokens: 1, promptTokens: 1, completionTokens: 1 },
    },
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('emailIntentClassifier — variante de cópia', () => {
  it('intent/urgency fullwidth e zero-width casam o vocabulário (sem_interesse não vira null)', async () => {
    invoke.mockResolvedValueOnce(
      aiResponse(
        JSON.stringify({
          intent: 'ｓｅｍ＿ｉｎｔｅｒｅｓｓｅ',
          urgency: 'ｂ\u200baixa',
          objections: ['ｐｒｅｃ̧ｏ\u200b alto', '\u200b\ufeff'],
          budgetMentioned: 'ｔｒｕｅ',
          nextStep: '\u200b',
          summary: 'Cliente\u200b recusou.',
          confidence: '０.９',
        }),
      ),
    );

    const result = await emailIntentClassifier.classify('Cliente: sem interesse.');

    expect(result.intent).toBe('sem_interesse');
    expect(result.urgency).toBe('baixa');
    expect(result.objections).toEqual(['preço alto']);
    expect(result.budgetMentioned).toBe(true);
    expect(result.nextStep).toBeNull();
    expect(result.summary).toBe('Cliente recusou.');
    expect(result.confidence).toBe(0.9);
  });

  it('só-invisível e fora do vocabulário seguem null, sem inventar sinal', async () => {
    invoke.mockResolvedValueOnce(
      aiResponse(
        JSON.stringify({
          intent: '\u200b\ufeff',
          urgency: 'urgentissimo',
          objections: ['\u00ad'],
          budgetMentioned: 'ｆａｌｓｅ',
          nextStep: '\u200b',
          summary: '\ufeff',
          confidence: 'ｎａｎ',
        }),
      ),
    );

    const result = await emailIntentClassifier.classify('texto qualquer');

    expect(result.intent).toBeNull();
    expect(result.urgency).toBeNull();
    expect(result.objections).toEqual([]);
    expect(result.budgetMentioned).toBe(false);
    expect(result.nextStep).toBeNull();
    expect(result.summary).toBeNull();
    expect(result.confidence).toBeNull();
  });

  it('confidence textual pt-BR casa o valor e segue limitada a 0–1', async () => {
    invoke.mockResolvedValueOnce(
      aiResponse(JSON.stringify({ intent: 'neutro', confidence: '１,５' })),
    );

    const result = await emailIntentClassifier.classify('texto qualquer');

    expect(result.intent).toBe('neutro');
    expect(result.confidence).toBe(1);
  });
});
