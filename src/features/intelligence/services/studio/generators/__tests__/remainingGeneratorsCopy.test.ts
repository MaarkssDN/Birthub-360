import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeTextMock = vi.fn();
const invokeStructuredMock = vi.fn();
const streamTextMock = vi.fn();
vi.mock('../../shared.js', () => ({
  SYSTEM_RULES: 'REGRAS DO SISTEMA',
  invokeText: (...args: unknown[]) => invokeTextMock(...args),
  invokeStructured: (...args: unknown[]) => invokeStructuredMock(...args),
  streamText: (...args: unknown[]) => streamTextMock(...args),
  jsonOnlyInstruction: (schema: string) => `RETORNE JSON: ${schema}`,
  stripCodeFence: (value: string) => value.trim(),
}));

import { generateAssistant } from '../assistant.js';
import { generateB2bMatrix } from '../b2bMatrix.js';
import { generateMethodology } from '../methodology.js';
import { generateOcrExtract } from '../ocrExtract.js';
import { generateRoleplay, generateRoleplayEvaluation } from '../roleplay.js';

const brand = { name: 'Birth Hub 360', description: 'Revenue OS de logística' };
const variantBrand = {
  name: 'Ｂｉｒｔｈ​ Hub 360',
  description: 'Revenue﻿ OS de logística',
};

describe('studio/generators restantes — artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invokeTextMock.mockResolvedValue('resposta');
    invokeStructuredMock.mockResolvedValue({ clarity: 70, objectionHandling: 60 });
    streamTextMock.mockResolvedValue('resposta');
  });

  it('b2b_matrix: marca/ICP/solução em variante casam a forma limpa no prompt', async () => {
    await generateB2bMatrix({
      kind: 'b2b_matrix',
      brand: variantBrand,
      inputs: {
        icp: 'Ｔｒａｎｓｐｏｒｔａｄｏｒａｓ de médio porte',
        solution: 'Gestão‍ de risco de carga',
      },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:b2b-matrix');
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain('Transportadoras de médio porte');
    expect(prompt).toContain('Gestão de risco de carga');
    expect(prompt).not.toContain('Ｔｒａｎｓｐｏｒｔａｄｏｒａｓ');
    expect(prompt).not.toContain('​');
  });

  it('b2b_matrix: ICP só-invisível falha explícito antes da IA', async () => {
    await expect(
      generateB2bMatrix({
        kind: 'b2b_matrix',
        brand,
        inputs: { icp: '​​', solution: 'Gestão de risco' },
      }),
    ).rejects.toThrow('icp');
    expect(invokeStructuredMock).not.toHaveBeenCalled();
  });

  it('ocr_extract: texto OCR em variante casa a forma limpa; só-invisível falha antes da IA', async () => {
    await generateOcrExtract({
      kind: 'ocr_extract',
      brand,
      inputs: { rawText: 'Ｔｒａｎｓｐｏｒｔｅｓ Ｓｉｌｖａ — (１１) ９８７６５-４３２１' },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:ocr-extract');
    expect(prompt).toContain('Transportes Silva — (11) 98765-4321');
    expect(prompt).not.toContain('Ｔｒａｎｓｐｏｒｔｅｓ');

    await expect(
      generateOcrExtract({ kind: 'ocr_extract', brand, inputs: { rawText: '﻿­' } }),
    ).rejects.toThrow('rawText');
    expect(invokeStructuredMock).toHaveBeenCalledTimes(1);
  });

  it('methodology: persona/dor/benefício em variante casam; techStack só-invisível vira vazio', async () => {
    await generateMethodology({
      kind: 'methodology',
      brand: variantBrand,
      inputs: {
        framework: 'spin',
        targetPersona: 'Ｄｉｒｅｔｏｒ de operações',
        companySegment: 'Transporte​ rodoviário',
        icpSize: '50 a 200 funcionários',
        techStack: '​​',
        solutionName: 'Birth Hub 360',
        mainPainPoint: 'Falta de visibilidade‍ das ocorrências',
        mainBenefit: 'Redução de custo operacional',
      },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:methodology:spin');
    expect(prompt).toContain('Diretor de operações');
    expect(prompt).toContain('Transporte rodoviário');
    expect(prompt).toContain('Falta de visibilidade das ocorrências');
    expect(prompt).toContain('"techStack": ""');
    expect(prompt).not.toContain('Ｄｉｒｅｔｏｒ');
  });

  it('assistant: pergunta/contexto/histórico em variante casam; turno só-invisível sai', async () => {
    await generateAssistant({
      kind: 'assistant',
      brand: variantBrand,
      inputs: {
        question: 'Ｃｏｍｏ abordar transportadoras?',
        mode: 'internal',
        localContext: 'Playbook​ de prospecção B2B',
        history: [
          { sender: 'user', text: 'Oi‍, tudo bem?' },
          { sender: 'assistant', text: '​​' },
        ],
      },
    });

    const [prompt, context] = invokeTextMock.mock.calls[0];
    expect(context).toBe('studio:assistant');
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain('Como abordar transportadoras?');
    expect(prompt).toContain('Playbook de prospecção B2B');
    expect(prompt).toContain('Usuário: Oi, tudo bem?');
    expect(prompt).not.toContain('Copiloto: ​');
    expect(prompt).not.toContain('Ｃｏｍｏ');
  });

  it('assistant: pergunta só-invisível falha explícito antes da IA', async () => {
    await expect(
      generateAssistant({
        kind: 'assistant',
        brand,
        inputs: { question: '​​', mode: 'general' },
      }),
    ).rejects.toThrow('question');
    expect(invokeTextMock).not.toHaveBeenCalled();
  });

  it('roleplay: mensagem/transcrição em variante casam; contexto só-invisível usa fallback', async () => {
    await generateRoleplay({
      kind: 'roleplay',
      brand: variantBrand,
      inputs: {
        persona: 'skeptical_cfo',
        message: 'Ｐｏｓｓｏ mostrar o ROI em 30 dias?',
        transcript: [
          { sender: 'sdr', text: 'Bom​ dia, sou da Birth Hub' },
          { sender: 'buyer', text: '​​' },
        ],
        playbookContext: '﻿',
      },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:roleplay');
    expect(prompt).toContain('Posso mostrar o ROI em 30 dias?');
    expect(prompt).toContain('Bom dia, sou da Birth Hub');
    expect(prompt).toContain('Nenhum contexto específico disponível.');
    expect(prompt).not.toContain('Ｐｏｓｓｏ');
  });

  it('roleplay_evaluation: transcrição em variante casa; toda só-invisível falha antes da IA', async () => {
    invokeStructuredMock.mockResolvedValueOnce({ overallScore: 70 });
    await generateRoleplayEvaluation({
      kind: 'roleplay_evaluation',
      brand,
      inputs: {
        persona: 'tech_director',
        difficulty: 'medio',
        transcript: [{ sender: 'sdr', text: 'Ｖａｍｏｓ falar de segurança?' }],
      },
    });

    const [prompt, context] = invokeStructuredMock.mock.calls[0];
    expect(context).toBe('studio:roleplay_evaluation');
    expect(prompt).toContain('Vamos falar de segurança?');
    expect(prompt).not.toContain('Ｖａｍｏｓ');

    await expect(
      generateRoleplayEvaluation({
        kind: 'roleplay_evaluation',
        brand,
        inputs: {
          persona: 'tech_director',
          difficulty: 'medio',
          transcript: [{ sender: 'sdr', text: '​​' }],
        },
      }),
    ).rejects.toThrow('transcript');
    expect(invokeStructuredMock).toHaveBeenCalledTimes(1);
  });
});
