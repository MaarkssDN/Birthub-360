import { describe, expect, it } from 'vitest';
import { roleplayEvaluationResultSchema, roleplayResultSchema } from '../schema.js';

// FIX-PLAYBOOKS-47: saída da IA do roleplay (studio) com artefato de cópia
// (fullwidth/zero-width). Nota textual em variante reprovava no z.number() cru
// e a avaliação inteira era perdida no invokeStructured; texto só-invisível
// contava para o min() e passava como réplica/resumo válido em branco.
describe('studio/schema roleplay — artefato de cópia', () => {
  it('nota textual fullwidth/vírgula casa o valor no turno', () => {
    const parsed = roleplayResultSchema.parse({
      reply: 'Entendo, mas o custo hoje já está no seu orçamento atual.',
      feedback: 'Boa escuta; faltou validar o próximo passo concreto.',
      clarity: '８５',
      objectionHandling: '70,0',
    });
    expect(parsed.clarity).toBe(85);
    expect(parsed.objectionHandling).toBe(70);
  });

  it('réplica só-invisível não passa como turno válido', () => {
    expect(() =>
      roleplayResultSchema.parse({
        reply: '​‌‍﻿­​‌‍﻿­​‌‍﻿­',
        feedback: 'Boa escuta; faltou validar o próximo passo concreto.',
        clarity: 80,
        objectionHandling: 70,
      }),
    ).toThrow();
  });

  it('avaliação: notas em variante casam, listas deduplicam nas duas grafias', () => {
    const parsed = roleplayEvaluationResultSchema.parse({
      overallScore: '８２',
      clarityScore: 80,
      objectionHandlingScore: '７５',
      closingScore: '60,0',
      strengths: ['Escuta ativa no início', 'Ｅｓｃｕｔａ ativa no início', '​‌‍'],
      improvements: ['Fechar com próximo passo datado'],
      summary:
        'Diagnóstico geral sólido, com escuta ativa e contorno de objeção; plano de ação: fechar sempre com próximo passo datado.',
    });
    expect(parsed.overallScore).toBe(82);
    expect(parsed.objectionHandlingScore).toBe(75);
    expect(parsed.closingScore).toBe(60);
    expect(parsed.strengths).toEqual(['Escuta ativa no início']);
  });

  it('nota só-invisível/fração textual falha explícito, sem fabricar nota', () => {
    const base = {
      clarityScore: 80,
      objectionHandlingScore: 75,
      closingScore: 60,
      strengths: ['Escuta ativa no início'],
      improvements: ['Fechar com próximo passo datado'],
      summary:
        'Diagnóstico geral sólido, com escuta ativa e contorno de objeção; plano de ação: fechar sempre com próximo passo datado.',
    };
    expect(() => roleplayEvaluationResultSchema.parse({ ...base, overallScore: '​‌‍' })).toThrow();
    expect(() => roleplayEvaluationResultSchema.parse({ ...base, overallScore: '82,5' })).toThrow();
    expect(() =>
      roleplayEvaluationResultSchema.parse({ ...base, overallScore: '１２０' }),
    ).toThrow();
  });
});
