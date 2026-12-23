import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  getAiModel: vi.fn(() => ({ invoke: mocks.invoke })),
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { warn: vi.fn() },
}));

import { AIProviderRouter } from '../aiProviderRouter.service.js';

// FIX-PROSPECCAO-63 — Base A sintética: nenhum dado real, nenhuma chamada de rede.
describe('AIProviderRouter — saída de IA e env em variante fullwidth/invisível', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    mocks.invoke.mockReset();
    delete process.env.GROQ_API_KEY;
    delete process.env.OLLAMA_BASE_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it('JSON NLP com estrutura/chaves/valores em variante casa a forma limpa', async () => {
    mocks.invoke.mockResolvedValue({
      content:
        '｀｀｀ｊｓｏｎ\n｛＂ｓｅｇｍｅｎｔｏ＂：＂ｅｎｇｅｎｈａｒｉａ＂，＂ｃｉｄａｄｅ＂：＂Ｃａｍｐｉｎａｓ＂，＂ｅｓｔａｄｏ＂：＂ｓｐ＂，＂ｐｏｒｔｅ＂：＂５１，２００＂，＂ｄｅｃｉｓｏｒＣａｒｇｏｓ＂：［＂Ｄｉｒｅｔｏｒ＂，＂diretor＂，＂\\u200b＂］，＂ｐａｌａｖｒａｓＣｈａｖｅ＂：＂ｏｂｒａｓ， obras＂，＂ｅｘｐｌａｎａｔｉｏｎ＂：＂ｂｕｓｃａ\\u200b local＂｝\n｀｀｀',
    });

    const result =
      await AIProviderRouter.getInstance().parseNaturalLanguageQuery('engenharia em Campinas');

    expect(result.criteria).toMatchObject({
      segmento: 'engenharia',
      cidade: 'Campinas',
      estado: 'SP',
      porte: '51,200',
      decisorCargos: ['Diretor'],
      palavrasChave: 'obras, obras',
    });
    expect(result.explanation).toBe('busca local');
    expect(result.suggestedKeywords).toEqual(['obras']);
  });

  it('opcional só-invisível vale ausente e explicação em branco usa o padrão', async () => {
    mocks.invoke.mockResolvedValue({
      content: JSON.stringify({
        segmento: '\u200b\ufeff',
        cidade: '\u200b',
        estado: '\ufeff',
        decisorCargos: ['\u200b'],
        palavrasChave: '\u200b',
        subsegmento: '\u200b',
        explanation: '\u200b',
      }),
    });

    const result = await AIProviderRouter.getInstance().parseNaturalLanguageQuery('busca');

    expect(result.criteria.segmento).toBe('');
    expect(result.criteria.cidade).toBeUndefined();
    expect(result.criteria.estado).toBeUndefined();
    expect(result.criteria.decisorCargos).toBeUndefined();
    expect(result.criteria.palavrasChave).toBeUndefined();
    expect(result.criteria.segmentoDetalhes).toBeUndefined();
    expect(result.explanation).toBe('Critérios interpretados por IA.');
    expect(result.suggestedKeywords).toEqual([]);
  });

  it('JSON inválido real segue no fallback, com prompt limpo e sem duplicar palavra', async () => {
    mocks.invoke.mockResolvedValue({ content: 'não é json' });

    const result = await AIProviderRouter.getInstance().parseNaturalLanguageQuery(
      'ｃａｍｐｉｎａｓ\u200b engenharia engenharia',
    );

    expect(result.criteria.segmento).toBe('campinas engenharia engenharia');
    expect(result.criteria.palavrasChave).toBe('campinas engenharia engenharia');
    expect(result.suggestedKeywords).toEqual(['campinas', 'engenharia']);
  });

  it('env só-invisível não configura Groq e URL Ollama em variante casa a forma limpa', async () => {
    process.env.GROQ_API_KEY = '\u200b\ufeff';
    const groq = await AIProviderRouter.getInstance().checkGroqHealth();
    expect(groq.configured).toBe(false);
    expect(groq.available).toBe(false);
    expect(mocks.invoke).not.toHaveBeenCalled();

    process.env.OLLAMA_BASE_URL = 'ｈｔｔｐｓ：／／ollama.exemplo.com／';
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({ models: [{ name: 'ｌｌａｍａ３：ｌａｔｅｓｔ' }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const ollama = await AIProviderRouter.getInstance().checkOllamaHealth();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://ollama.exemplo.com/api/tags',
      expect.anything(),
    );
    expect(ollama).toMatchObject({ configured: true, available: true, model: 'llama3:latest' });
  });
});
