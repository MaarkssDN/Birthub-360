import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeTextMock = vi.fn();
vi.mock('../../shared.js', () => ({
  SYSTEM_RULES: 'REGRAS DO SISTEMA',
  invokeText: (...args: unknown[]) => invokeTextMock(...args),
  stripCodeFence: (value: string) =>
    value
      .replace(/^```[a-z0-9_+-]*\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim(),
}));

import { generateAutomation } from '../automation.js';

const baseRequest = {
  kind: 'automation' as const,
  brand: { name: 'Birth Hub 360', description: 'Revenue OS de logística' },
  inputs: {
    triggerId: 'new_lead',
    trigger: 'Novo lead criado',
    actionId: 'send_to_bitrix',
    action: 'Enviar para Bitrix',
    toolId: 'bitrix',
    tool: 'Bitrix24',
    aiLayerId: 'qualify',
    aiLayer: 'Qualificação por IA',
    goal: 'Qualificar e enviar leads automaticamente para o Bitrix assim que criados',
  },
};

describe('studio/generators/automation — artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invokeTextMock.mockResolvedValueOnce('Blueprint').mockResolvedValueOnce('codigo');
  });

  it('manifesto e prompts casam IDs/rótulos/objetivo na forma limpa', async () => {
    const result = await generateAutomation({
      ...baseRequest,
      brand: { ...baseRequest.brand, name: 'Ｂｉｒｔｈ\u200B Hub 360' },
      inputs: {
        triggerId: 'ｎｅｗ＿ｌｅａｄ',
        trigger: 'Ｎｏｖｏ\u200B lead criado',
        actionId: 'ｓｅｎｄ＿ｔｏ＿ｂｉｔｒｉｘ',
        action: 'Enviar\uFEFF para Bitrix',
        toolId: 'ｂｉｔｒｉｘ',
        tool: 'Ｂｉｔｒｉｘ２４',
        aiLayerId: 'ｑｕａｌｉｆｙ',
        aiLayer: 'Qualificação\u00AD por IA',
        goal: 'Ｑｕａｌｉｆｉｃａｒ\u200B leads novos',
      },
    });

    const manifest = JSON.parse(result.n8nJson);
    expect(manifest).toMatchObject({
      name: 'Automação: Qualificar leads novos',
      orchestration_target: 'bitrix',
      trigger: { id: 'new_lead', label: 'Novo lead criado' },
      processing: { ai_layer: 'qualify', label: 'Qualificação por IA' },
      action: { id: 'send_to_bitrix', label: 'Enviar para Bitrix' },
    });

    const prompts = invokeTextMock.mock.calls.map(([prompt]) => prompt).join('\n');
    expect(prompts).toContain('Birth Hub 360');
    expect(prompts).toContain('"triggerId": "new_lead"');
    expect(prompts).toContain('"tool": "Bitrix24"');
    expect(prompts).toContain('"goal": "Qualificar leads novos"');
    expect(prompts).not.toContain('ｎｅｗ');
    expect(prompts).not.toContain('\u200B');
  });

  it('ID só-invisível falha explícito antes de chamar a IA, sem manifesto fantasma', async () => {
    await expect(
      generateAutomation({
        ...baseRequest,
        inputs: { ...baseRequest.inputs, triggerId: '\u200B\uFEFF' },
      }),
    ).rejects.toThrow(/triggerId/);

    expect(invokeTextMock).not.toHaveBeenCalled();
  });

  it('objetivo só-invisível falha explícito antes de chamar a IA', async () => {
    await expect(
      generateAutomation({
        ...baseRequest,
        inputs: { ...baseRequest.inputs, goal: '\u200B\u200C\u200D\uFEFF\u00AD' },
      }),
    ).rejects.toThrow(/goal/);

    expect(invokeTextMock).not.toHaveBeenCalled();
  });

  it('entrada limpa segue idêntica e continua rascunho com revisão obrigatória', async () => {
    const result = await generateAutomation(baseRequest);

    const manifest = JSON.parse(result.n8nJson);
    expect(manifest.name).toBe(
      'Automação: Qualificar e enviar leads automaticamente para o Bitrix assim que criados',
    );
    expect(manifest.status).toBe('draft');
    expect(manifest.requires_review_before_activation).toBe(true);
    expect(invokeTextMock).toHaveBeenCalledTimes(2);
  });
});
