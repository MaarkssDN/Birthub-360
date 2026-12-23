import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeStructuredMock = vi.fn();
vi.mock('../../shared.js', () => ({
  SYSTEM_RULES: 'REGRAS DO SISTEMA',
  invokeStructured: (...args: unknown[]) => invokeStructuredMock(...args),
  jsonOnlyInstruction: (schema: string) => `RETORNE JSON: ${schema}`,
  // Mesma implementação real de shared.ts (FIX-PLAYBOOKS-49).
  safeIdentifier: (value: string) => {
    const normalized = value
      .normalize('NFKC')
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    const identifier = normalized.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
    return identifier || 'GeneratedAgent';
  },
}));

import { generateSuperagent } from '../superagent.js';

const baseRequest = {
  kind: 'superagent' as const,
  brand: { name: 'Birth Hub 360', description: 'Revenue OS de logística' },
  inputs: {
    name: 'Agente Qualificador',
    provider: 'openai',
    model: 'gpt-5',
    role: 'Qualificador de leads',
    temperature: 0.4,
    memory: 'buffer',
    tools: ['crm_lookup'],
  },
};

describe('studio/generators/superagent — artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invokeStructuredMock.mockResolvedValue({ summary: 'Resumo', systemPrompt: 'Prompt' });
  });

  it('scaffold e prompt casam nome/provedor/modelo/ferramentas na forma limpa', async () => {
    const result = await generateSuperagent({
      ...baseRequest,
      brand: { name: 'Ｂｉｒｔｈ\u200B Hub 360', description: 'Revenue\uFEFF OS de logística' },
      inputs: {
        name: 'Ａｇｅｎｔｅ\u200B Qualificador',
        provider: 'ｏｐｅｎａｉ',
        model: 'ｇｐｔ-５',
        role: 'Qualificador\u00AD de leads',
        temperature: 0.4,
        memory: 'ｂｕｆｆｅｒ',
        tools: ['ｃｒｍ＿ｌｏｏｋｕｐ', 'crm_lookup', '\u200B\uFEFF', 'ｃａｌｅｎｄａｒ'],
      },
    });

    const jsonConfig = JSON.parse(result.jsonConfig);
    expect(jsonConfig).toMatchObject({
      agent_id: 'agent_agente_qualificador',
      name: 'Agente Qualificador',
      role: 'Qualificador de leads',
      target_llm: { provider: 'openai', model: 'gpt-5', temperature: 0.4 },
      memory: { type: 'buffer' },
      tools: ['crm_lookup', 'calendar'],
      status: 'draft',
      requires_review_before_deploy: true,
    });
    expect(result.pythonScript).toContain('class Agente_QualificadorAgent:');
    expect(result.pythonScript).toContain('self.name = "Agente Qualificador"');
    expect(result.pythonScript).toContain('self.model = "gpt-5"');

    const [prompt] = invokeStructuredMock.mock.calls[0];
    expect(prompt).toContain('Birth Hub 360');
    expect(prompt).toContain('"provider": "openai"');
    expect(prompt).toContain('"model": "gpt-5"');
    expect(prompt).not.toContain('ｏｐｅｎａｉ');
    expect(prompt).not.toContain('\u200B');
  });

  it('nome só-invisível falha explícito antes de chamar a IA, sem scaffold fantasma', async () => {
    await expect(
      generateSuperagent({
        ...baseRequest,
        inputs: { ...baseRequest.inputs, name: '\u200B\uFEFF\u00AD' },
      }),
    ).rejects.toThrow(/name/);

    expect(invokeStructuredMock).not.toHaveBeenCalled();
  });

  it('modelo só-invisível falha explícito antes de chamar a IA', async () => {
    await expect(
      generateSuperagent({
        ...baseRequest,
        inputs: { ...baseRequest.inputs, model: '\u200B\u200D' },
      }),
    ).rejects.toThrow(/model/);

    expect(invokeStructuredMock).not.toHaveBeenCalled();
  });

  it('entrada limpa segue idêntica e continua rascunho com revisão obrigatória', async () => {
    const result = await generateSuperagent(baseRequest);

    const jsonConfig = JSON.parse(result.jsonConfig);
    expect(jsonConfig.agent_id).toBe('agent_agente_qualificador');
    expect(jsonConfig.tools).toEqual(['crm_lookup']);
    expect(jsonConfig.status).toBe('draft');
    expect(jsonConfig.requires_review_before_deploy).toBe(true);
    expect(invokeStructuredMock).toHaveBeenCalledTimes(1);
  });
});
