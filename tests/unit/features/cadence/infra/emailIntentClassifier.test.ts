import { afterEach, describe, expect, it, vi } from 'vitest';

/** CYC-003 (onda 26) — implementação real do `IntentClassifierPort` para réplica de e-mail, mesmo padrão de extração já testado para WhatsApp em conversation-intelligence.service.test.ts. */

const mockEnv: Record<string, unknown> = { AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: '*' };
vi.mock('../../../../../src/config/env.js', () => ({ env: mockEnv }));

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
  mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
});

describe('emailIntentClassifier', () => {
  it('extrai o sinal do JSON devolvido pelo modelo', async () => {
    invoke.mockResolvedValueOnce(
      aiResponse(
        JSON.stringify({
          intent: 'alta_intencao_compra',
          urgency: 'alta',
          objections: ['preço alto'],
          budgetMentioned: true,
          nextStep: 'Enviar contrato',
          summary: 'Cliente confirmou fechamento.',
          confidence: 0.87,
        }),
      ),
    );

    const result = await emailIntentClassifier.classify('Cliente: Fechado, pode mandar o contrato.', 'org-1');

    expect(result).toMatchObject({
      intent: 'alta_intencao_compra',
      urgency: 'alta',
      objections: ['preço alto'],
      budgetMentioned: true,
      nextStep: 'Enviar contrato',
      summary: 'Cliente confirmou fechamento.',
      confidence: 0.87,
    });
  });

  it('descarta um intent fora do vocabulário permitido em vez de propagar lixo', async () => {
    invoke.mockResolvedValueOnce(
      aiResponse(JSON.stringify({ intent: 'inventado_pelo_modelo', urgency: 'urgentissimo' })),
    );

    const result = await emailIntentClassifier.classify('texto qualquer', 'org-1');

    expect(result.intent).toBeNull();
    expect(result.urgency).toBeNull();
  });

  it('cai para um resultado neutro (nunca lança) quando o modelo devolve algo que não é JSON', async () => {
    invoke.mockResolvedValueOnce(aiResponse('não é json'));

    const result = await emailIntentClassifier.classify('texto qualquer', 'org-1');

    expect(result.intent).toBeNull();
    expect(result.confidence).toBeNull();
  });
});

describe('FIX-SENTIMENTO-5 — PII redigida antes do LLM e sem raw cru', () => {
  it('não envia CPF/e-mail ao modelo nem devolve saída crua', async () => {
    invoke.mockResolvedValueOnce(
      aiResponse(
        JSON.stringify({
          intent: 'alta_intencao_compra',
          urgency: 'media',
          objections: [],
          budgetMentioned: false,
          nextStep: 'Ligar para 123.456.789-00',
          summary: 'Cliente 123.456.789-00 pediu proposta.',
          confidence: 0.7,
        }),
      ),
    );

    const result = await emailIntentClassifier.classify(
      'Cliente: meu CPF é 123.456.789-00, e-mail cliente@teste.invalid.',
      'org-1',
    );

    const prompt = JSON.stringify(invoke.mock.calls[0]);
    expect(prompt).not.toContain('123.456.789-00');
    expect(prompt).not.toContain('cliente@teste.invalid');
    expect(result.summary).not.toContain('123.456.789-00');
    expect(JSON.stringify(result.raw)).not.toContain('123.456.789-00');
  });
});

describe('FIX-SENTIMENTO-6 — gate de consentimento LGPD por tenant', () => {
  it('sem base legal da organização não invoca o modelo e devolve neutro', async () => {
    mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;

    const result = await emailIntentClassifier.classify('Cliente: quero fechar.', 'org-sem-base');

    expect(invoke).not.toHaveBeenCalled();
    expect(result.intent).toBeNull();
    expect(result.raw).toEqual({ consentBlocked: true });
  });

  it('sem organizationId também bloqueia (fail-closed)', async () => {
    mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-1';

    const result = await emailIntentClassifier.classify('Cliente: quero fechar.');

    expect(invoke).not.toHaveBeenCalled();
    expect(result.intent).toBeNull();
  });
});
