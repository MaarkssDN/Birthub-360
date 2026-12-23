import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeTextMock = vi.fn();
const invokeStructuredMock = vi.fn();
vi.mock('../../shared.js', () => ({
  SYSTEM_RULES: 'REGRAS DO SISTEMA',
  invokeText: (...args: unknown[]) => invokeTextMock(...args),
  invokeStructured: (...args: unknown[]) => invokeStructuredMock(...args),
  jsonOnlyInstruction: (schema: string) => `RETORNE JSON: ${schema}`,
  stripCodeFence: (value: string) =>
    value
      .replace(/^```[a-z0-9_+-]*\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim(),
}));

import { generateScript } from '../script.js';
import { generateTraining } from '../training.js';

const brand = { name: 'Birth Hub 360', description: 'Revenue OS de logística' };
const scriptInputs = {
  language: 'Python',
  purpose: 'Enriquecer CNPJ',
  framework: 'nenhum',
  complexity: 'simples',
  customContext: 'Sem dependências externas',
};

describe('studio/generators script/training — artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invokeTextMock.mockResolvedValue('print("oi")');
    invokeStructuredMock.mockResolvedValue({ ok: true });
  });

  it('script: marca/especificação em variante casam a forma limpa no prompt', async () => {
    await generateScript({
      kind: 'script',
      brand: { name: 'Ｂｉｒｔｈ\u200B Hub 360', description: 'Revenue\uFEFF OS de logística' },
      inputs: {
        language: 'Ｐｙｔｈｏｎ',
        purpose: 'Enriquecer\u200D CNPJ',
        framework: 'ｎｅｎｈｕｍ',
        complexity: 'simples\u00AD',
        customContext: 'Sem dependências\u200B externas',
      },
    });

    const [prompt, context] = invokeTextMock.mock.calls[0];
    expect(context).toBe('studio:script');
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain(JSON.stringify(scriptInputs, null, 2));
    expect(prompt).not.toContain('Ｐｙｔｈｏｎ');
    expect(prompt).not.toContain('\u200B');
  });

  it('script: contexto opcional só-invisível vira vazio, sem fantasma no prompt', async () => {
    await generateScript({
      kind: 'script',
      brand,
      inputs: { ...scriptInputs, customContext: '\u200B\uFEFF\u00AD' },
    });

    const [prompt] = invokeTextMock.mock.calls[0];
    expect(prompt).toContain('"customContext": ""');
    expect(prompt).not.toContain('\u200B');
  });

  it('training: marca/tema em variante casam a forma limpa no prompt', async () => {
    await generateTraining({
      kind: 'training',
      brand: { name: 'Ｂｉｒｔｈ Hub 360', description: 'Revenue OS de logística\u200D' },
      inputs: { topic: 'Como tratar\u200B objeção de ｐｒｅｃｏ' },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:training');
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain('Tema solicitado: Como tratar objeção de preco');
    expect(prompt).not.toContain('ｐｒｅｃｏ');
    expect(prompt).not.toContain('\u200B');
  });

  it('obrigatório só-invisível falha explícito antes de chamar a IA', async () => {
    await expect(
      generateScript({
        kind: 'script',
        brand,
        inputs: { ...scriptInputs, language: '\u200B\uFEFF' },
      }),
    ).rejects.toThrow(/language/);
    await expect(
      generateTraining({ kind: 'training', brand, inputs: { topic: '\u200B\u200D\u00AD' } }),
    ).rejects.toThrow(/topic/);

    expect(invokeTextMock).not.toHaveBeenCalled();
    expect(invokeStructuredMock).not.toHaveBeenCalled();
  });

  it('entrada limpa segue idêntica no prompt', async () => {
    await generateScript({ kind: 'script', brand, inputs: scriptInputs });
    await generateTraining({
      kind: 'training',
      brand,
      inputs: { topic: 'Como tratar objeção de preço' },
    });

    expect(invokeTextMock.mock.calls[0][0]).toContain(JSON.stringify(scriptInputs, null, 2));
    expect(invokeStructuredMock.mock.calls[0][0]).toContain(
      'Tema solicitado: Como tratar objeção de preço',
    );
  });
});
