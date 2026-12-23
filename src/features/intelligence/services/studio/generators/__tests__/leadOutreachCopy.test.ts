import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeStructuredMock = vi.fn();
vi.mock('../../shared.js', () => ({
  SYSTEM_RULES: 'REGRAS DO SISTEMA',
  invokeStructured: (...args: unknown[]) => invokeStructuredMock(...args),
  jsonOnlyInstruction: (schema: string) => `RETORNE JSON: ${schema}`,
}));

import { generateCallScript } from '../callScript.js';
import { generateEmail } from '../email.js';
import { generateMessage } from '../message.js';

const inputs = {
  companyName: 'Transportes Silva',
  contactName: 'Maria',
  sector: 'Logística',
  role: 'Diretora de Operações',
  technologies: ['SAP'],
  companySize: '50-200',
  tone: 'consultative' as const,
};
const brand = { name: 'Birth Hub 360', description: 'Revenue OS de logística' };

describe('studio/generators email/message/call_script — artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invokeStructuredMock.mockResolvedValue({ ok: true });
  });

  it('e-mail: marca/lead/tecnologias em variante casam a forma limpa no prompt, sem duplicar', async () => {
    await generateEmail({
      kind: 'email',
      brand: { name: 'Ｂｉｒｔｈ\u200B Hub 360', description: 'Revenue\uFEFF OS de logística' },
      inputs: {
        companyName: 'Ｔｒａｎｓｐｏｒｔｅｓ\u200B Silva',
        contactName: 'Ｍａｒｉａ',
        sector: 'Logística\u00AD',
        role: 'Diretora de Operações',
        technologies: ['ＳＡＰ', 'SAP', '\u200B\uFEFF', 'ＴＭＳ'],
        companySize: '５０-２００',
        tone: 'consultative',
      },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:email');
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain('"companyName": "Transportes Silva"');
    expect(prompt).toContain('"contactName": "Maria"');
    expect(prompt).toContain('"companySize": "50-200"');
    expect(prompt).toContain('"technologies": [\n    "SAP",\n    "TMS"\n  ]');
    expect(prompt).not.toContain('Ｔｒａｎｓｐｏｒｔｅｓ');
    expect(prompt).not.toContain('\u200B');
  });

  it('mensagem e roteiro de ligação: mesmo lead em variante casa a forma limpa', async () => {
    const variantInputs = {
      ...inputs,
      companyName: 'Ｔｒａｎｓｐｏｒｔｅｓ Silva',
      contactName: 'Ｍａｒｉａ\u200D',
    };
    await generateMessage({ kind: 'message', brand, inputs: variantInputs });
    await generateCallScript({ kind: 'call_script', brand, inputs: variantInputs });

    for (const [prompt] of invokeStructuredMock.mock.calls) {
      expect(prompt).toContain('"companyName": "Transportes Silva"');
      expect(prompt).toContain('"contactName": "Maria"');
      expect(prompt).not.toContain('Ｔｒａｎｓｐｏｒｔｅｓ');
    }
    expect(invokeStructuredMock.mock.calls[0][1]).toBe('studio:message');
    expect(invokeStructuredMock.mock.calls[1][1]).toBe('studio:call-script');
  });

  it('contato só-invisível falha explícito antes de chamar a IA, sem abordagem fantasma', async () => {
    await expect(
      generateEmail({
        kind: 'email',
        brand,
        inputs: { ...inputs, contactName: '\u200B\uFEFF\u00AD' },
      }),
    ).rejects.toThrow(/contactName/);

    expect(invokeStructuredMock).not.toHaveBeenCalled();
  });

  it('empresa só-invisível falha explícito antes de chamar a IA', async () => {
    await expect(
      generateMessage({
        kind: 'message',
        brand,
        inputs: { ...inputs, companyName: '\u200B\u200D' },
      }),
    ).rejects.toThrow(/companyName/);

    expect(invokeStructuredMock).not.toHaveBeenCalled();
  });

  it('entrada limpa segue idêntica no prompt', async () => {
    await generateEmail({ kind: 'email', brand, inputs });

    const [prompt] = invokeStructuredMock.mock.calls[0];
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain(JSON.stringify(inputs, null, 2));
    expect(invokeStructuredMock).toHaveBeenCalledTimes(1);
  });
});
