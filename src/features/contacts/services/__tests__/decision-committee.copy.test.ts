import { beforeEach, describe, expect, it, vi } from 'vitest';

const ai = vi.hoisted(() => ({
  content: '{}',
  prompts: [] as string[],
  fail: false,
}));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  getAiModel: vi.fn(() => ({
    invoke: vi.fn(async (messages: Array<{ content: string }>) => {
      ai.prompts = messages.map((m) => String(m.content));
      if (ai.fail) throw new Error('ai indisponivel');
      return {
        content: ai.content,
        response_metadata: { model: 'test', tokenUsage: { totalTokens: 1 } },
      };
    }),
  })),
  logAiUsage: vi.fn(async () => {}),
  cleanAndParseJson: vi.fn((str: string) => JSON.parse(str)),
}));

const { DecisionCommitteeService } = await import('../decision-committee.service.js');

describe('FIX-LEADS-54 — comitê de decisão com invisível/fullwidth de cópia', () => {
  beforeEach(() => {
    ai.content = '{}';
    ai.prompts = [];
    ai.fail = false;
  });

  it('entrada copiada vai limpa ao prompt e contato só-invisível não vira membro fantasma', async () => {
    ai.content = JSON.stringify({
      members: [
        {
          name: 'Mariana Souza',
          role: 'Diretora de Operações',
          buyingRole: 'Decisor Operacional',
          approachStrategy: 'Dor operacional',
          urgencyLevel: 'Alta',
        },
      ],
      primaryTarget: 'Mariana Souza',
      recommendations: ['Abordar a diretora'],
    });
    const service = new DecisionCommitteeService();
    const result = await service.mapCommittee(
      [
        {
          name: 'Ｍａｒｉａｎａ\u200b Ｓｏｕｚａ',
          role: 'Ｄｉｒｅｔｏｒａ de Operações',
          email: 'ＭＡＲＩＡＮＡ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
          department: '\u200b\ufeff',
        },
        { name: '\u200b\ufeff', role: 'Gerente' },
      ],
      '\u200b',
    );
    const human = ai.prompts[1] ?? '';
    expect(human).toContain('Mariana Souza');
    expect(human).toContain('mariana@empresa.com.br');
    expect(human).not.toContain('Ｍａｒｉａｎａ');
    expect(human).not.toContain('\u200b');
    expect(human).toContain('Empresa de Transporte e Logística');
    expect(result.members).toHaveLength(1);
    expect(result.companyContext).toBeUndefined();
  });

  it('saída da IA em variante casa os domínios e duplicado nas duas grafias entra uma vez', async () => {
    ai.content = JSON.stringify({
      members: [
        {
          name: 'Ｃａｒｌｏｓ\u200b Ｌｉｍａ',
          role: 'Ｄｉｒｅｔｏｒ Ｆｉｎａｎｃｅｉｒｏ',
          buyingRole: 'Ｄｅｃｉｓｏｒ Ｅｃｏｎôｍｉｃｏ\u200b',
          approachStrategy: 'Foco\u200b em ROI',
          urgencyLevel: 'Ａｌｔａ',
        },
        {
          name: 'Carlos Lima',
          role: 'Diretor Financeiro',
          buyingRole: 'Decisor Econômico',
          approachStrategy: 'Duplicado',
          urgencyLevel: 'Baixa',
        },
        {
          name: '\u200b',
          role: 'Gerente',
          buyingRole: 'Influenciador Técnico',
          approachStrategy: 'Fantasma',
          urgencyLevel: 'Média',
        },
      ],
      primaryTarget: 'Ｃａｒｌｏｓ Ｌｉｍａ',
      recommendations: ['Priorizar\u200b o CFO', '\u200b\ufeff'],
    });
    const service = new DecisionCommitteeService();
    const result = await service.mapCommittee([{ name: 'Carlos Lima' }]);
    expect(result.members).toHaveLength(1);
    expect(result.members[0]).toEqual({
      name: 'Carlos Lima',
      role: 'Diretor Financeiro',
      buyingRole: 'Decisor Econômico',
      approachStrategy: 'Foco em ROI',
      urgencyLevel: 'Alta',
    });
    expect(result.primaryTarget).toBe('Carlos Lima');
    expect(result.recommendations).toEqual(['Priorizar o CFO']);
  });

  it('enum fora do domínio e alvo só-invisível caem nos padrões seguros', async () => {
    ai.content = JSON.stringify({
      members: [
        {
          name: 'Ana',
          role: '\u200b',
          buyingRole: 'Chefe Supremo',
          approachStrategy: '\u200b',
          urgencyLevel: 'Urgente',
        },
      ],
      primaryTarget: '\u200b',
      recommendations: [],
    });
    const service = new DecisionCommitteeService();
    const result = await service.mapCommittee([{ name: 'Ana' }]);
    expect(result.members[0].buyingRole).toBe('Decisor Operacional');
    expect(result.members[0].urgencyLevel).toBe('Média');
    expect(result.members[0].role).toBe('Não especificado');
    expect(result.members[0].approachStrategy).toBe('Validar influência no processo de compras.');
    expect(result.primaryTarget).toBe('Ana');
  });

  it('contingência sem IA usa contatos limpos e ignora só-invisível', async () => {
    ai.fail = true;
    const service = new DecisionCommitteeService();
    const result = await service.mapCommittee([
      { name: 'Ｊｏãｏ\u200b Ｓｉｌｖａ', role: 'Ｇｅｒｅｎｔｅ' },
      { name: '\ufeff', role: 'Diretor' },
    ]);
    expect(result.members).toHaveLength(1);
    expect(result.members[0].name).toBe('João Silva');
    expect(result.members[0].role).toBe('Gerente');
    expect(result.primaryTarget).toBe('João Silva');
  });
});
