import { describe, expect, it } from 'vitest';
import { methodologyResultSchema } from '../schema.js';

const meta = {
  persona: 'Diretor comercial',
  icpSize: '50 a 200 funcionários',
  fitAssessment: 'Fit provável, confirmar orçamento e prazo.',
};
const q = (label: string) => `Pergunta aberta sobre ${label} atual da operação?`;

describe('methodologyResultSchema com artefato de cópia', () => {
  it('type em variante casa a metodologia e listas deduplicam nas duas grafias', () => {
    const parsed = methodologyResultSchema.parse({
      type: 'ｓｐｉｎ',
      meta,
      situation: [
        q('processo'),
        q('processo').replace('Pergunta', 'Ｐｅｒｇｕｎｔａ'),
        q('equipe'),
        q('ferramentas'),
      ],
      problem: [q('perda'), q('retrabalho'), q('atraso')],
      implication: [q('custo'), q('receita'), q('risco')],
      needPayoff: [q('ganho'), q('tempo'), q('previsibilidade')],
    });
    expect(parsed.type).toBe('spin');
    if (parsed.type === 'spin') expect(parsed.situation).toHaveLength(3);
  });

  it('item só-invisível não conta para o mínimo da lista', () => {
    const result = methodologyResultSchema.safeParse({
      type: 'spin',
      meta,
      situation: [q('processo'), q('equipe'), '\u200B\uFEFF\u00AD'],
      problem: [q('perda'), q('retrabalho'), q('atraso')],
      implication: [q('custo'), q('receita'), q('risco')],
      needPayoff: [q('ganho'), q('tempo'), q('previsibilidade')],
    });
    expect(result.success).toBe(false);
  });

  it('texto só-invisível não passa como campo válido e type desconhecido falha', () => {
    const invisible = methodologyResultSchema.safeParse({
      type: 'meddpicc',
      meta,
      metrics: '\u200B'.repeat(12),
      economicBuyer: 'CFO aprova o orçamento anual.',
      decisionCriteria: 'Critérios de preço e prazo.',
      decisionProcess: 'Processo com compras e jurídico.',
      paperProcess: 'Contrato padrão da empresa.',
      identifiedPain: 'Dor de perda de receita.',
      champion: 'Gerente comercial interno.',
      competitors: 'Concorrente direto conhecido.',
    });
    expect(invisible.success).toBe(false);
    expect(methodologyResultSchema.safeParse({ type: 'ｘｙｚ', meta }).success).toBe(false);
  });

  it('checklist SNAP em variante deduplica e preserva texto livre', () => {
    const parsed = methodologyResultSchema.parse({
      type: 'ｓｎａｐ\u200B',
      meta,
      simple: {
        description: 'Descrição simples da proposta comercial.',
        checklist: ['Confirmar orçamento', 'Ｃｏｎｆｉｒｍａｒ orçamento', 'Mapear decisores'],
      },
      invaluable: {
        description: 'Valor único da proposta comercial.',
        differentiator: 'Diferencial comprovado do produto.',
      },
      align: {
        description: 'Alinhamento com a estratégia atual.',
        strategicFit: 'Fit com a meta trimestral.',
      },
      priorities: {
        description: 'Prioridade máxima do trimestre.',
        urgencyTrigger: 'Gatilho de urgência do cliente.',
      },
    });
    expect(parsed.type).toBe('snap');
    if (parsed.type === 'snap') expect(parsed.simple.checklist).toHaveLength(2);
  });
});
