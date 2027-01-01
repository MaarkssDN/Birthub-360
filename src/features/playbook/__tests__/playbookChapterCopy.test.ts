import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PLAYBOOKS-37: o gerador de capítulo do playbook (`playbook-ai.service`)
 * era a fronteira que faltava — entrada copiada (tópico/segmento/público
 * fullwidth ou só-invisível) ia crua para o prompt e para o capítulo de
 * fallback, e a saída da IA voltava crua: título incasável, item
 * só-invisível nas listas e script quebrado passavam como capítulo válido.
 * Rótulo casa a forma limpa; texto livre preserva a grafia e perde só o
 * invisível; item sem campo real é descartado e capítulo sem conteúdo real
 * cai no fallback, nunca sucesso quebrado.
 */
const invokeMock = vi.fn();
const getAiModelMock = vi.fn((..._args: unknown[]) => ({ invoke: invokeMock }));
const cleanAndParseJsonMock = vi.fn();

vi.mock('../../../lib/ai/gateway.js', () => ({
  getAiModel: (...args: unknown[]) => getAiModelMock(...args),
  cleanAndParseJson: (...args: unknown[]) => cleanAndParseJsonMock(...args),
  logAiUsage: vi.fn(),
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { PlaybookAiService } = await import('../services/playbook-ai.service');

afterEach(() => {
  vi.clearAllMocks();
});

function aiChapter(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Capítulo limpo',
    targetPersona: 'Diretor de Frota',
    diagnosticQuestionsSpin: {
      situation: ['Quantos veículos?'],
      problem: ['Quebras frequentes?'],
      implication: ['Custo do dia parado?'],
      needPayoff: ['Travar o baú ajudaria?'],
    },
    objectionTurnaroundScripts: [
      {
        customerSays: 'Já tenho seguro.',
        recommendedReply: 'O seguro paga depois; a telemetria impede.',
        psychologicalRationale: 'Perda do contrato pesa mais.',
      },
    ],
    goldenRules: ['Valide antes de redirecionar.'],
    checklistForSuccess: ['Validar decisor'],
    ...overrides,
  };
}

function aiOk(chapter: unknown) {
  invokeMock.mockResolvedValue({
    content: 'x',
    response_metadata: { model: 'test-model', tokenUsage: {} },
  });
  cleanAndParseJsonMock.mockReturnValue(chapter);
}

describe('gerador de capítulo do playbook (FIX-PLAYBOOKS-37)', () => {
  it('entrada copiada casa a forma limpa no prompt e padrão só-invisível não entra', async () => {
    aiOk(aiChapter());
    const service = new PlaybookAiService();

    await service.generatePlaybookChapter({
      topic: 'Ｐｒｅçｏ\u200b alto',
      targetAudience: 'ＳＤＲ' as never,
      industrySegment: 'Ｔｒａｎｓｐｏｒｔａｄｏｒａｓ\ufeff',
      winningPatternsObserved: ['\u200b\ufeff', 'Pergunta\u200b de frota'],
    });

    const human = invokeMock.mock.calls[0][0][1].content as string;
    expect(human).toContain('"topic": "Preço alto"');
    expect(human).toContain('"targetAudience": "SDR"');
    expect(human).toContain('"industrySegment": "Transportadoras"');
    expect(human).toContain('Pergunta de frota');
    expect(human).not.toContain('\u200b');
  });

  it('tópico ou segmento só-invisível é erro visível sem chamar a IA', async () => {
    const service = new PlaybookAiService();

    await expect(
      service.generatePlaybookChapter({
        topic: '\u200b\ufeff',
        targetAudience: 'SDR',
        industrySegment: 'Transportadoras',
      }),
    ).rejects.toThrow();
    await expect(
      service.generatePlaybookChapter({
        topic: 'Preço alto',
        targetAudience: 'SDR',
        industrySegment: '\u200b',
      }),
    ).rejects.toThrow();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('saída da IA: título casa a forma limpa, texto livre perde só o invisível e item quebrado é descartado', async () => {
    aiOk(
      aiChapter({
        title: 'Ａｂｅｒｔｕｒａ\u200b consultiva',
        targetPersona: 'Ｄｉｒｅｔｏｒ\ufeff de Frota',
        diagnosticQuestionsSpin: {
          situation: ['\u200b', 'Quantos\u200b veículos?'],
          problem: ['Quebras frequentes?'],
          implication: ['Custo do dia parado?'],
          needPayoff: ['Travar o baú ajudaria?'],
        },
        objectionTurnaroundScripts: [
          {
            customerSays: '\u200b',
            recommendedReply: 'Resposta órfã',
            psychologicalRationale: 'Sem objeção real',
          },
          {
            customerSays: 'Já tenho\u200b seguro.',
            recommendedReply: 'O seguro paga depois; a telemetria impede.',
            psychologicalRationale: 'Perda do contrato pesa mais.',
          },
        ],
        goldenRules: ['\ufeff', 'Valide\u200b antes de redirecionar.'],
        checklistForSuccess: ['Validar decisor'],
      }),
    );
    const service = new PlaybookAiService();

    const chapter = await service.generatePlaybookChapter({
      topic: 'Abertura consultiva',
      targetAudience: 'Closer',
      industrySegment: 'Transportadoras',
    });

    expect(chapter.title).toBe('Abertura consultiva');
    expect(chapter.targetPersona).toBe('Diretor de Frota');
    expect(chapter.diagnosticQuestionsSpin.situation).toEqual(['Quantos veículos?']);
    expect(chapter.objectionTurnaroundScripts).toHaveLength(1);
    expect(chapter.objectionTurnaroundScripts[0].customerSays).toBe('Já tenho seguro.');
    expect(chapter.goldenRules).toEqual(['Valide antes de redirecionar.']);
  });

  it('capítulo da IA sem conteúdo real cai no fallback com a entrada limpa, nunca sucesso quebrado', async () => {
    aiOk(
      aiChapter({
        title: '\u200b\ufeff',
        diagnosticQuestionsSpin: { situation: [], problem: [], implication: [], needPayoff: [] },
        objectionTurnaroundScripts: [],
        goldenRules: ['\u200b'],
        checklistForSuccess: [],
      }),
    );
    const service = new PlaybookAiService();

    const chapter = await service.generatePlaybookChapter({
      topic: 'Ｐｒｅçｏ\u200b alto',
      targetAudience: 'SDR',
      industrySegment: 'Ｔｒａｎｓｐｏｒｔａｄｏｒａｓ',
    });

    expect(chapter.title).toBe('Preço alto');
    expect(chapter.targetPersona).toBe('Transportadoras');
    expect(chapter.diagnosticQuestionsSpin.situation.length).toBeGreaterThan(0);
    expect(chapter.objectionTurnaroundScripts.length).toBeGreaterThan(0);
  });
});
