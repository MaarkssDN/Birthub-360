// Destino no repo (após destrave do clone): tests/unit/conversationSummary.test.ts
// Fixtures sintéticas inline para não criar caminho novo sem convenção confirmada.
import { describe, expect, it } from 'vitest';
import {
  analyzeConversationPtBr,
  redactBasicPii,
} from '../../src/lib/ai/nlp/conversationSummary.js';

describe('75 Yara — resumo e sentimento de conversa pt-BR', () => {
  it('classifica conversa positiva e extrai ação', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Recebi a proposta e achei o valor muito bom para o prazo.' },
      { role: 'atendente', text: 'Perfeito, vou enviar o contrato hoje para você aprovar.' },
    ]);
    expect(result.sentiment).toBe('POSITIVE');
    expect(result.actionItems.some((item) => /enviar o contrato/i.test(item))).toBe(true);
  });

  it('sinaliza risco de churn mesmo com elogio sarcástico', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'O atendimento foi excelente, só que não! Uma enrolação total.' },
      { role: 'cliente', text: 'Cansei de esperar, se não resolver vou cancelar o contrato.' },
    ]);
    expect(result.sentiment).toBe('NEGATIVE');
    expect(result.risks).toContain('risco_churn');
  });

  it('não ecoa e-mail/telefone no resumo', () => {
    const result = analyzeConversationPtBr([
      {
        role: 'cliente',
        text: 'Meu e-mail ficticio é cliente.exemplo@teste.invalid, pode enviar a proposta.',
      },
    ]);
    expect(result.summary).not.toContain('cliente.exemplo@teste.invalid');
  });

  it('redige CPF formatado e telefone; CPF cru, nome e endereço ficam no contrato Teca/Gaia', () => {
    const formatted = redactBasicPii('CPF 000.000.000-00 e fone (11) 98888-7777.');
    expect(formatted).toContain('[cpf removido]');
    expect(formatted).toContain('[telefone removido]');
    expect(formatted).not.toContain('000.000.000-00');
    expect(formatted).not.toContain('98888-7777');
    const raw = redactBasicPii('CPF 00000000000 da Maria Exemplo na Rua das Flores 10');
    expect(raw).toContain('00000000000');
    expect(raw).toContain('Maria Exemplo');
    expect(raw).toContain('Rua das Flores');
  });

  it('conversa vazia é NEUTRAL com resumo explícito', () => {
    const result = analyzeConversationPtBr([{ role: 'sistema', text: 'Início.' }]);
    expect(result.sentiment).toBe('NEUTRAL');
    expect(result.summary).toBe('Sem conteúdo analisável na conversa.');
  });
});

describe('75 Yara — bordas (ampliação 2026-12-13)', () => {
  it('peso do cliente prevalece sobre elogio do atendente', () => {
    const result = analyzeConversationPtBr([
      { role: 'atendente', text: 'Nosso serviço é excelente e perfeito para você.' },
      { role: 'cliente', text: 'Para mim foi um descaso completo até agora.' },
    ]);
    expect(result.sentiment).toBe('NEGATIVE');
  });

  it('sistema fica fora de contagem e cobertura', () => {
    const result = analyzeConversationPtBr([
      { role: 'sistema', text: 'Mensagem automática excelente do sistema.' },
      { role: 'cliente', text: 'Foi muito bom o retorno.' },
      { role: 'cliente', text: 'Preciso do relatório mensal.' },
    ]);
    expect(result.messageCount).toBe(2);
    expect(result.sentimentCoverage).toBe(0.5);
  });
});

describe('75 Yara — tendência do sentimento do cliente', () => {
  it('MELHORANDO quando cliente sai de reclamação para satisfação', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Isso foi um descaso, ninguém retornou.' },
      { role: 'atendente', text: 'Vou enviar a solução ainda hoje.' },
      { role: 'cliente', text: 'Agora sim, achei ótimo, muito bom.' },
    ]);
    expect(result.sentimentTrend).toBe('MELHORANDO');
  });

  it('PIORANDO quando cliente sai de satisfação para risco de churn', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Gostei da proposta inicial recebida.' },
      { role: 'cliente', text: 'Cansei de esperar, vou cancelar tudo.' },
    ]);
    expect(result.sentimentTrend).toBe('PIORANDO');
  });

  it('ESTAVEL sem variação e SEM_DADOS com menos de 2 mensagens do cliente', () => {
    expect(
      analyzeConversationPtBr([
        { role: 'cliente', text: 'Preciso do relatório mensal.' },
        { role: 'cliente', text: 'Também preciso da nota do mês.' },
      ]).sentimentTrend,
    ).toBe('ESTAVEL');
    expect(
      analyzeConversationPtBr([{ role: 'cliente', text: 'Achei ótimo o retorno.' }]).sentimentTrend,
    ).toBe('SEM_DADOS');
  });
});

describe('75 Yara — tópicos comerciais da conversa', () => {
  it('conta mensagens por tópico e ordena por frequência', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'O preço da proposta ficou acima do orçamento.' },
      { role: 'atendente', text: 'Consigo desconto no valor se fechar o contrato.' },
      { role: 'cliente', text: 'E o prazo de implantação do contrato?' },
    ]);
    // Empate de frequência desempata por nome do tópico (contrato < preco).
    expect(result.topics[0]).toEqual({ topic: 'contrato', messageCount: 2 });
    expect(result.topics).toContainEqual({ topic: 'preco', messageCount: 2 });
    expect(result.topics).toContainEqual({ topic: 'contrato', messageCount: 2 });
    expect(result.topics).toContainEqual({ topic: 'prazo', messageCount: 1 });
    expect(result.topics).toContainEqual({ topic: 'proposta', messageCount: 1 });
  });

  it('sem tópico comercial retorna lista vazia, sem inventar', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Bom dia, tudo bem por aí?' },
    ]);
    expect(result.topics).toEqual([]);
  });
});

describe('75 Yara — urgência derivada dos sinais', () => {
  it('ALTA com risco de churn', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Cansei de esperar, vou cancelar tudo.' },
    ]);
    expect(result.urgency).toBe('ALTA');
  });

  it('MEDIA com insatisfação sem churn e BAIXA em conversa positiva', () => {
    expect(
      analyzeConversationPtBr([
        { role: 'cliente', text: 'Isso foi um descaso comigo.' },
      ]).urgency,
    ).toBe('MEDIA');
    expect(
      analyzeConversationPtBr([
        { role: 'cliente', text: 'Achei ótimo, muito bom o retorno.' },
      ]).urgency,
    ).toBe('BAIXA');
  });
});

describe('75 Yara — perguntas em aberto do cliente', () => {
  it('pergunta após a última fala do atendente fica em aberto', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Qual o prazo de implantação?' },
      { role: 'atendente', text: 'São dez dias úteis.' },
      { role: 'cliente', text: 'E o desconto vale até quando?' },
    ]);
    expect(result.openQuestions).toEqual(['E o desconto vale até quando?']);
  });

  it('sem pergunta pendente retorna lista vazia', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Qual o prazo de implantação?' },
      { role: 'atendente', text: 'São dez dias úteis.' },
    ]);
    expect(result.openQuestions).toEqual([]);
  });
});

describe('75 Yara — próximo passo sugerido', () => {
  it('urgência ALTA prioriza contato imediato', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Cansei de esperar, vou cancelar tudo.' },
    ]);
    expect(result.suggestedNextStep).toContain('contato imediato');
  });

  it('pergunta em aberto vira próximo passo; sem pendência, acompanhamento', () => {
    expect(
      analyzeConversationPtBr([
        { role: 'cliente', text: 'O desconto vale até quando?' },
      ]).suggestedNextStep,
    ).toContain('perguntas em aberto');
    expect(
      analyzeConversationPtBr([
        { role: 'cliente', text: 'Achei ótimo, muito bom.' },
        { role: 'atendente', text: 'Obrigado pelo retorno.' },
      ]).suggestedNextStep,
    ).toContain('acompanhamento normal');
  });
});
