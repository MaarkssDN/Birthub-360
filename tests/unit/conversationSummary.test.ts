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
      analyzeConversationPtBr([{ role: 'cliente', text: 'Isso foi um descaso comigo.' }]).urgency,
    ).toBe('MEDIA');
    expect(
      analyzeConversationPtBr([{ role: 'cliente', text: 'Achei ótimo, muito bom o retorno.' }])
        .urgency,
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
      analyzeConversationPtBr([{ role: 'cliente', text: 'O desconto vale até quando?' }])
        .suggestedNextStep,
    ).toContain('perguntas em aberto');
    expect(
      analyzeConversationPtBr([
        { role: 'cliente', text: 'Achei ótimo, muito bom.' },
        { role: 'atendente', text: 'Obrigado pelo retorno.' },
      ]).suggestedNextStep,
    ).toContain('acompanhamento normal');
  });
});

describe('FIX-SENTIMENTO-2 — redação ampliada de PII', () => {
  it('redige CPF/CNPJ sem formatação, CNPJ formatado e cartão', () => {
    const out = redactBasicPii(
      'CPF 12345678901, CNPJ 12.345.678/0001-90, outro 12345678000190, cartão 4111 1111 1111 1111.',
    );
    expect(out).not.toContain('12345678901');
    expect(out).not.toContain('12.345.678/0001-90');
    expect(out).not.toContain('12345678000190');
    expect(out).not.toContain('4111');
    expect(out).toContain('[cpf removido]');
    expect(out).toContain('[cnpj removido]');
    expect(out).toContain('[cartão removido]');
  });
});

describe('FIX-SENTIMENTO-5 — CEP e endereço', () => {
  it('redige CEP e logradouro com número', () => {
    const out = redactBasicPii('Moro na Rua das Flores, 123, CEP 01310-100, pode entregar.');
    expect(out).not.toContain('01310-100');
    expect(out).not.toContain('Rua das Flores');
    // CEP dentro do logradouro é componente do endereço: um marcador só.
    expect(out).toContain('[endereço removido]');
  });
});

describe('FIX-SENTIMENTO-7 — teto verbatim em highlights', () => {
  it('sentença gigante não vira resumo gigante', () => {
    const long = `Estou muito insatisfeito com o atendimento ${'e continuo aguardando uma solução definitiva '.repeat(40)}sem retorno.`;
    const result = analyzeConversationPtBr([{ role: 'cliente', text: long }]);
    for (const highlight of result.highlights) {
      expect(highlight.length).toBeLessThanOrEqual(280);
    }
    expect(result.summary.length).toBeLessThanOrEqual(300);
  });
});

describe('DSP-H70-SENTIMENTO-SUMMARY-CAP-PII — redação/cap residual', () => {
  it('redige cartão contínuo/Amex e CPF/CNPJ espaçados', () => {
    const out = redactBasicPii(
      'cartão 4111111111111111, amex 3782 822463 10005, cpf 123 456 789 01, cnpj 12 345 678 0001 90.',
    );
    expect(out).not.toContain('4111111111111111');
    expect(out).not.toContain('3782');
    expect(out).not.toContain('123 456 789 01');
    expect(out).not.toContain('12 345 678 0001 90');
    expect(out).toContain('[cartão removido]');
    expect(out).toContain('[cpf removido]');
    expect(out).toContain('[cnpj removido]');
  });

  it('summary agregado e openQuestions têm teto total', () => {
    const messages = Array.from({ length: 5 }, (_, index) => ({
      role: 'cliente' as const,
      text: `Problema ${index} com proposta e prazo ${'detalhe relevante '.repeat(30)}sem retorno?`,
    }));
    const result = analyzeConversationPtBr(messages, { maxHighlights: 5 });
    expect(result.summary.length).toBeLessThanOrEqual(900);
    for (const question of result.openQuestions) {
      expect(question.length).toBeLessThanOrEqual(280);
      expect(question).not.toContain('\n');
    }
  });
});

describe('FIX-SENTIMENTO-10 — faixa morta na tendência', () => {
  it('variação de um marcador diluída não vira tendência', () => {
    const result = analyzeConversationPtBr([
      { role: 'cliente', text: 'Recebi o material ontem.' },
      { role: 'cliente', text: 'Vou olhar com calma.' },
      { role: 'cliente', text: 'Qual o prazo de entrega?' },
      { role: 'cliente', text: 'Achei ótimo.' },
    ]);
    expect(result.sentimentTrend).toBe('ESTAVEL');
  });
});

describe('DSP-H70-SENTIMENTO-LEXICOS — nome/endereço do recognizer BR', () => {
  it('redige nome com gatilho e endereço sem número', () => {
    const out = redactBasicPii(
      'Cliente: Mariana Silva relatou demora. Entregar na Rua das Flores, São Paulo.',
    );
    expect(out).not.toContain('Mariana Silva');
    expect(out).toContain('[nome removido]');
    expect(out).not.toContain('Rua das Flores');
    expect(out).toContain('[endereço removido]');
  });

  it('nome livre capitalizado com verbo de pessoa é redigido sem NER', () => {
    const out = redactBasicPii('Mariana Silva aprovou a proposta ontem.');
    expect(out).not.toContain('Mariana Silva');
    expect(out).toContain('[nome removido] aprovou');
  });
});

describe('DSP-H70-SENTIMENTO-NOME-LIVRE — heurística sem custo', () => {
  it('redige nome livre com verbo, com contexto e minúsculo após falei com', () => {
    expect(redactBasicPii('A Mariana Silva pediu retorno.')).not.toContain('Mariana Silva');
    expect(redactBasicPii('Falei com Mariana Silva ontem.')).not.toContain('Mariana Silva');
    expect(redactBasicPii('falei com mariana silva ontem.')).not.toContain('mariana silva');
  });

  it('redige cidade/bairro livres só com contexto de moradia/entrega', () => {
    const entrega = redactBasicPii('Entregar em São Paulo, bairro Moema, amanhã.');
    expect(entrega).not.toContain('São Paulo');
    expect(entrega).not.toContain('Moema');
    expect(entrega).toContain('amanhã');
    expect(redactBasicPii('Moro em Campinas e quero cancelar.')).not.toContain('Campinas');
    expect(redactBasicPii('moro em campinas e quero cancelar.')).not.toContain('campinas');
    expect(redactBasicPii('Cliente mora no bairro Moema.')).not.toContain('Moema');
    expect(redactBasicPii('Endereço é no Centro, perto da praça.')).not.toContain('Centro');
  });

  it('falso positivo: produto, equipe, dia e cidade sem contexto preservados', () => {
    expect(redactBasicPii('O Plano Premium foi aprovado ontem.')).toContain('Plano Premium');
    expect(redactBasicPii('A Equipe Comercial aprovou a proposta.')).toContain(
      'Equipe Comercial',
    );
    expect(redactBasicPii('Segunda Feira teremos reunião.')).toContain('Segunda Feira');
    expect(redactBasicPii('Atendemos São Paulo e Campinas.')).toContain('São Paulo');
    expect(redactBasicPii('A proposta de São Paulo foi aprovada.')).toContain('São Paulo');
    expect(redactBasicPii('falei com suporte técnico ontem.')).toContain('suporte técnico');
    expect(redactBasicPii('Moro em casa e quero cancelar.')).toContain('casa');
  });
});

describe('DSP-H70-SENTIMENTO-ADDRESS-GULOSO — span de endereço limitado', () => {
  it('preserva cláusula seguinte sem vazar número/CEP/complemento', () => {
    const out = redactBasicPii(
      'Cliente: Mariana Silva mora na Rua das Flores, 123, apto 45, CEP 01310-100, pode entregar amanhã.',
    );
    expect(out).not.toContain('Mariana Silva');
    expect(out).not.toContain('Rua das Flores');
    expect(out).not.toContain('123');
    expect(out).not.toContain('apto 45');
    expect(out).not.toContain('01310-100');
    expect(out).toContain('[nome removido]');
    expect(out).toContain('[endereço removido]');
    expect(out).toContain('pode entregar amanhã');
  });

  it('preserva sentença seguinte após endereço sem vírgula final', () => {
    const out = redactBasicPii(
      'Entregar na Avenida Paulista 1000 bloco B cliente pediu retorno urgente.',
    );
    expect(out).not.toContain('Avenida Paulista');
    expect(out).not.toContain('1000');
    expect(out).not.toContain('bloco B');
    expect(out).toContain('cliente pediu retorno urgente');
  });
});

describe('DSP-H70-SENTIMENTO-CONSUMIDORES-ADDRESS — matriz de consumidores', () => {
  it('segundo endereço na mesma sentença não vaza número/cidade', () => {
    const comNumero = redactBasicPii(
      'Entregar na Rua das Flores, 123, e retirar na Rua das Palmeiras, 456, amanhã.',
    );
    expect(comNumero).not.toContain('Rua das Palmeiras');
    expect(comNumero).not.toContain('456');
    expect(comNumero).toContain('amanhã');

    const comCidade = redactBasicPii(
      'Entregar na Rua das Flores, 123, e retirar na Rua das Palmeiras, São Paulo, amanhã.',
    );
    expect(comCidade).not.toContain('Rua das Palmeiras');
    expect(comCidade).not.toContain('São Paulo');
    expect(comCidade).toContain('amanhã');
  });

  it('endereço longo truncado pelo recognizer não vaza condomínio/bairro/cidade/UF/CEP', () => {
    const out = redactBasicPii(
      'Entregar na Rua Professor Doutor João Batista de Almeida Prado, 1234, apartamento 567, bloco C, condomínio Residencial Jardim das Acácias, bairro Vila Nova Conceição, São Paulo, SP, CEP 04538-133, cliente pediu retorno urgente amanhã.',
    );
    expect(out).not.toContain('Jardim das Acácias');
    expect(out).not.toContain('Vila Nova Conceição');
    expect(out).not.toContain('São Paulo');
    expect(out).not.toContain('04538-133');
    expect(out).toContain('cliente pediu retorno urgente amanhã');
  });

  it('bairro/cidade minúsculos e condomínio/edifício são redigidos sem comer a cláusula', () => {
    const minusculo = redactBasicPii(
      'Entregar na Rua das Flores, 123, vila mariana, são paulo, pode entregar amanhã.',
    );
    expect(minusculo).not.toContain('vila mariana');
    expect(minusculo).not.toContain('são paulo');
    expect(minusculo).toContain('pode entregar amanhã');

    const condominio = redactBasicPii(
      'Entregar na Rua das Flores, 123, condomínio Jardim das Acácias, pode entregar.',
    );
    expect(condominio).not.toContain('Jardim das Acácias');
    expect(condominio).toContain('pode entregar');

    const edificio = redactBasicPii(
      'Entregar na Rua das Flores, 123, edifício Central Park, pode entregar.',
    );
    expect(edificio).not.toContain('Central Park');
    expect(edificio).toContain('pode entregar');
  });

  it('s/n, fundos e andar ordinal não vazam', () => {
    const semNumero = redactBasicPii(
      'Entregar na Rua das Flores, s/n, fundos, pode entregar amanhã.',
    );
    expect(semNumero).not.toContain('s/n');
    expect(semNumero).not.toContain('fundos');
    expect(semNumero).toContain('pode entregar amanhã');

    const ordinal = redactBasicPii(
      'Entregar na Avenida Paulista, 1000, 13º andar sala 10, pode entregar amanhã.',
    );
    expect(ordinal).not.toContain('13º andar');
    expect(ordinal).not.toContain('sala 10');
    expect(ordinal).toContain('pode entregar amanhã');
  });

  it('falso positivo: segmento capitalizado de cláusula/sentimento é preservado', () => {
    const sentimento = redactBasicPii(
      'Moro na Rua das Flores, 123, São Paulo, Cliente Insatisfeito, pediu retorno.',
    );
    expect(sentimento).not.toContain('São Paulo');
    expect(sentimento).toContain('Cliente Insatisfeito');
    expect(sentimento).toContain('pediu retorno');

    const urgencia = redactBasicPii(
      'Moro na Rua das Flores, 123, Urgência Alta, cliente insatisfeito.',
    );
    expect(urgencia).toContain('Urgência Alta');
    expect(urgencia).toContain('cliente insatisfeito');

    const logradouroPublico = redactBasicPii('Na Avenida Paulista teremos reunião amanhã.');
    expect(logradouroPublico).toContain('teremos reunião amanhã');

    const comercial = redactBasicPii(
      'Moro na Rua das Flores, 123, Moema, produto errado, pediu retorno.',
    );
    expect(comercial).not.toContain('Moema');
    expect(comercial).toContain('produto errado');
  });

  it('bairro/cidade sem vírgula após o número são redigidos sem comer a cláusula', () => {
    const capitalizado = redactBasicPii(
      'Entregar na Rua das Flores 123 Moema São Paulo pode entregar amanhã.',
    );
    expect(capitalizado).not.toContain('Moema');
    expect(capitalizado).not.toContain('São Paulo');
    expect(capitalizado).toContain('pode entregar amanhã');

    const minusculo = redactBasicPii(
      'Entregar na Rua das Flores 123 vila mariana são paulo pode entregar amanhã.',
    );
    expect(minusculo).not.toContain('vila mariana');
    expect(minusculo).not.toContain('são paulo');
    expect(minusculo).toContain('pode entregar amanhã');
  });
});

describe('DSP-H70-SENTIMENTO-REFERENCIA-ENDERECO — referência de endereço', () => {
  it('referência identificável após endereço é redigida sem comer a cláusula', () => {
    const portao = redactBasicPii(
      'Entregar na Rua das Flores, 123, portão azul, cliente pediu retorno.',
    );
    expect(portao).not.toContain('portão azul');
    expect(portao).toContain('cliente pediu retorno');

    const metro = redactBasicPii(
      'Moro na Rua das Flores, 123, próximo ao metrô Sé, pode entregar amanhã.',
    );
    expect(metro).not.toContain('metrô Sé');
    expect(metro).toContain('pode entregar amanhã');
  });

  it('referência solta com contexto de moradia/entrega é redigida', () => {
    const moradia = redactBasicPii('Moro próximo ao metrô Sé e estou insatisfeito.');
    expect(moradia).not.toContain('metrô Sé');
    expect(moradia).toContain('insatisfeito');

    const entrega = redactBasicPii('Entregar em frente à padaria do Zé amanhã.');
    expect(entrega).not.toContain('padaria do Zé');
    expect(entrega).toContain('amanhã');

    const referencia = redactBasicPii('Referência: casa do portão azul, pode entregar.');
    expect(referencia).not.toContain('portão azul');
    expect(referencia).toContain('pode entregar');
  });

  it('marco fora da lista original e nome minúsculo são redigidos', () => {
    const pizzaria = redactBasicPii('Moro em frente à pizzaria do bairro e estou insatisfeito.');
    expect(pizzaria).not.toContain('pizzaria');
    expect(pizzaria).toContain('insatisfeito');

    const ponto = redactBasicPii(
      'Entregar na Rua das Flores, 123, perto do ponto de ônibus, cliente pediu retorno.',
    );
    expect(ponto).not.toContain('ponto de ônibus');
    expect(ponto).toContain('cliente pediu retorno');

    const metroMinusculo = redactBasicPii('Moro próximo ao metrô sé e estou insatisfeito.');
    expect(metroMinusculo).not.toContain('metrô sé');
    expect(metroMinusculo).toContain('insatisfeito');

    const padariaMinuscula = redactBasicPii('Entregar em frente à padaria do zé amanhã.');
    expect(padariaMinuscula).not.toContain('padaria do zé');
    expect(padariaMinuscula).toContain('amanhã');

    const casaCor = redactBasicPii(
      'Entregar na Rua das Flores, 123, ao lado da casa amarela, pode entregar.',
    );
    expect(casaCor).not.toContain('casa amarela');
    expect(casaCor).toContain('pode entregar');
  });

  it('falso positivo: marco genérico sem contexto de endereço é preservado', () => {
    expect(redactBasicPii('O próximo prazo do contrato vence amanhã.')).toContain(
      'próximo prazo',
    );
    expect(redactBasicPii('Estamos perto do fim da implantação.')).toContain('perto do fim');
    expect(redactBasicPii('Moro perto da escola e trabalho de casa.')).toContain('trabalho');
  });

  it('falso positivo: uso genérico de próximo/portão/referência é preservado', () => {
    expect(redactBasicPii('O próximo passo é agendar a reunião.')).toContain('próximo passo');
    expect(redactBasicPii('O portão de embarque mudou para o 12.')).toContain('portão de embarque');
    expect(redactBasicPii('A referência do produto está no contrato.')).toContain(
      'referência do produto',
    );
    expect(redactBasicPii('Ficamos em frente à tela durante a reunião.')).toContain(
      'em frente à tela',
    );
  });
});

describe('DSP-H70-SENTIMENTO-NOME-SOLTO — nome minúsculo sem NER pago', () => {
  it('redige nome minúsculo com verbo de pessoa e nome comum solto com sobrenome', () => {
    expect(redactBasicPii('mariana silva aprovou a proposta ontem.')).not.toContain(
      'mariana silva',
    );
    expect(redactBasicPii('a mariana silva pediu retorno urgente.')).not.toContain(
      'mariana silva',
    );
    expect(redactBasicPii('mariana silva, insatisfeita com o atendimento.')).not.toContain(
      'mariana silva',
    );
    expect(redactBasicPii('Resumo: joao pedro santos, cliente insatisfeito.')).not.toContain(
      'joao pedro santos',
    );
    expect(redactBasicPii('oi mariana, pode entregar amanhã?')).not.toContain('mariana');
    expect(redactBasicPii('obrigado, fernanda.')).not.toContain('fernanda');
  });

  it('falso positivo: substantivo comum, cidade e cláusula preservados', () => {
    expect(redactBasicPii('a equipe comercial aprovou a proposta.')).toContain(
      'equipe comercial',
    );
    expect(redactBasicPii('o suporte técnico respondeu ontem.')).toContain('suporte técnico');
    expect(redactBasicPii('a proposta comercial foi aprovada.')).toContain('proposta comercial');
    expect(redactBasicPii('atendemos são paulo e campinas.')).toContain('são paulo');
    expect(redactBasicPii('a vitória foi comemorada pela equipe.')).toContain('vitória');
    expect(redactBasicPii('a explicação ficou clara para o cliente.')).toContain('clara');
    const estado = redactBasicPii('mariana ficou insatisfeita com o atendimento.');
    expect(estado).not.toContain('mariana');
    expect(estado).toContain('insatisfeita');
  });
});

describe('DSP-H70-SENTIMENTO-NOME-RARO — fora da lista de prenomes, sem NER pago', () => {
  it('redige nome raro solto com contexto forte', () => {
    expect(redactBasicPii('zuleica quaresma, insatisfeita com o atendimento.')).not.toContain(
      'zuleica quaresma',
    );
    expect(redactBasicPii('Resumo: xerxes bragança, cliente insatisfeito.')).not.toContain(
      'xerxes bragança',
    );
    expect(redactBasicPii('oi zuleica, pode entregar amanhã?')).not.toContain('zuleica');
    expect(redactBasicPii('obrigado, xerxes.')).not.toContain('xerxes');
    expect(redactBasicPii('zuleica aprovou a proposta ontem.')).not.toContain('zuleica');
    expect(redactBasicPii('Zuleica pediu retorno urgente.')).not.toContain('Zuleica');
    const estado = redactBasicPii('zuleica ficou insatisfeita com o atendimento.');
    expect(estado).not.toContain('zuleica');
    expect(estado).toContain('insatisfeita');
  });

  it('falso positivo: sujeito comum, vocativo genérico e cláusula preservados', () => {
    expect(redactBasicPii('a equipe comercial, insatisfeita com o prazo.')).toContain(
      'equipe comercial',
    );
    expect(redactBasicPii('oi pessoal, pode entregar amanhã?')).toContain('pessoal');
    expect(redactBasicPii('obrigado, equipe.')).toContain('equipe');
    expect(redactBasicPii('o sistema respondeu ontem.')).toContain('sistema');
    expect(redactBasicPii('a proposta ficou pronta para o cliente.')).toContain('proposta');
    expect(redactBasicPii('a explicação ficou clara para o cliente.')).toContain('explicação');
    expect(redactBasicPii('atendemos são paulo e campinas.')).toContain('são paulo');
  });
});

describe('DSP-H70-SENTIMENTO-SUJEITO-COMUM — falso positivo sem NER pago', () => {
  it('preserva instituição/setor e documento/objeto antes de verbo', () => {
    expect(redactBasicPii('o banco aprovou o crédito.')).toContain('banco');
    expect(redactBasicPii('a diretoria aprovou o orçamento.')).toContain('diretoria');
    expect(redactBasicPii('o jurídico respondeu ontem.')).toContain('jurídico');
    expect(redactBasicPii('a transportadora retornou hoje.')).toContain('transportadora');
    expect(redactBasicPii('o relatório ficou pronto.')).toContain('relatório');
    expect(redactBasicPii('a campanha ficou ativa.')).toContain('campanha');
    expect(redactBasicPii('a casa ficou vazia.')).toContain('casa');
    expect(redactBasicPii('o cartão ficou bloqueado.')).toContain('cartão');
    expect(redactBasicPii('loja parceira, insatisfeita com a entrega.')).toContain(
      'loja parceira',
    );
    expect(redactBasicPii('oi amigo, pode ajudar?')).toContain('amigo');
  });

  it('nome raro com contexto forte segue redigido', () => {
    expect(redactBasicPii('zuleica aprovou a proposta ontem.')).not.toContain('zuleica');
    expect(redactBasicPii('a zuleica aprovou a proposta ontem.')).not.toContain('zuleica');
    expect(redactBasicPii('zuleica quaresma, insatisfeita com o atendimento.')).not.toContain(
      'zuleica quaresma',
    );
    expect(redactBasicPii('oi zuleica, pode entregar amanhã?')).not.toContain('zuleica');
  });
});

describe('DSP-H70-SENTIMENTO-SOBRENOME-STOPLIST — sobrenome coincidente sem NER pago', () => {
  it('redige sobrenome igual à stoplist depois de cabeça de nome', () => {
    expect(redactBasicPii('zuleica casa, insatisfeita com o atendimento.')).not.toContain(
      'zuleica casa',
    );
    expect(redactBasicPii('zuleica banco aprovou a proposta ontem.')).not.toContain(
      'zuleica banco',
    );
    expect(redactBasicPii('mariana clara aprovou a proposta ontem.')).not.toContain(
      'mariana clara',
    );
    expect(redactBasicPii('mariana branco, insatisfeita com o atendimento.')).not.toContain(
      'mariana branco',
    );
    expect(redactBasicPii('mariana da casa aprovou a proposta ontem.')).not.toContain(
      'mariana da casa',
    );
    expect(redactBasicPii('falei com mariana marco ontem.')).not.toContain('mariana marco');
    expect(redactBasicPii('Mariana Marco aprovou a proposta ontem.')).not.toContain(
      'Mariana Marco',
    );
    const estado = redactBasicPii('zuleica rosa ficou insatisfeita com o atendimento.');
    expect(estado).not.toContain('zuleica rosa');
    expect(estado).toContain('insatisfeita');
  });

  it('falso positivo: cabeça de sujeito comum segue preservada', () => {
    expect(redactBasicPii('o banco aprovou o crédito.')).toContain('banco');
    expect(redactBasicPii('a casa ficou vazia.')).toContain('casa');
    expect(redactBasicPii('a casa azul ficou vazia.')).toContain('casa azul');
    expect(redactBasicPii('loja parceira, insatisfeita com a entrega.')).toContain(
      'loja parceira',
    );
    expect(redactBasicPii('loja nova ficou aberta.')).toContain('loja nova');
    expect(redactBasicPii('a campanha nova ficou ativa.')).toContain('campanha nova');
    expect(redactBasicPii('a equipe comercial aprovou a proposta.')).toContain(
      'equipe comercial',
    );
    expect(redactBasicPii('a explicação ficou clara para o cliente.')).toContain('clara');
    expect(redactBasicPii('atendemos são paulo e campinas.')).toContain('são paulo');
  });
});

describe('DSP-H70-SENTIMENTO-CABECA-AMBIGUA — cabeça ambígua sem NER pago', () => {
  it('redige prenome ambíguo e cabeça-sobrenome com contexto forte', () => {
    expect(redactBasicPii('casa silva, insatisfeita com o atendimento.')).not.toContain(
      'casa silva',
    );
    expect(redactBasicPii('casa da silva, insatisfeita com o atendimento.')).not.toContain(
      'casa da silva',
    );
    expect(redactBasicPii('branco silva, insatisfeito com o atendimento.')).not.toContain(
      'branco silva',
    );
    expect(redactBasicPii('clara aprovou a proposta ontem.')).not.toContain('clara');
    expect(redactBasicPii('clara silva aprovou a proposta ontem.')).not.toContain('clara');
    expect(redactBasicPii('clara silva, insatisfeita com o atendimento.')).not.toContain(
      'clara silva',
    );
    expect(redactBasicPii('rosa aprovou a proposta ontem.')).not.toContain('rosa');
    expect(redactBasicPii('vitória aprovou a proposta ontem.')).not.toContain('vitória');
    expect(redactBasicPii('esperança aprovou a proposta ontem.')).not.toContain('esperança');
    expect(redactBasicPii('marco aprovou a proposta ontem.')).not.toContain('marco');
    expect(redactBasicPii('oi clara, pode entregar amanhã?')).not.toContain('clara');
    expect(redactBasicPii('obrigado, rosa.')).not.toContain('rosa');
    expect(redactBasicPii('clara, insatisfeita com o atendimento.')).not.toContain('clara');
    const estado = redactBasicPii('clara ficou insatisfeita com o atendimento.');
    expect(estado).not.toContain('clara');
    expect(estado).toContain('insatisfeita');
  });

  it('falso positivo: sujeito comum, frase comum e instituição preservados', () => {
    expect(redactBasicPii('a casa ficou vazia.')).toContain('casa');
    expect(redactBasicPii('a casa azul ficou vazia.')).toContain('casa azul');
    expect(redactBasicPii('casa bonita, insatisfeita com o atendimento.')).toContain(
      'casa bonita',
    );
    expect(redactBasicPii('o banco aprovou o crédito.')).toContain('banco');
    expect(redactBasicPii('banco silva, insatisfeito com o atendimento.')).toContain(
      'banco silva',
    );
    expect(redactBasicPii('a explicação ficou clara para o cliente.')).toContain('clara');
    expect(redactBasicPii('a resposta clara ficou registrada.')).toContain('resposta clara');
    expect(redactBasicPii('a cor rosa ficou no catálogo.')).toContain('cor rosa');
    expect(redactBasicPii('o marco legal foi aprovado ontem.')).toContain('marco legal');
    expect(redactBasicPii('a vitória foi comemorada pela equipe.')).toContain('vitória');
    expect(redactBasicPii('loja parceira, insatisfeita com a entrega.')).toContain(
      'loja parceira',
    );
  });
});

describe('DSP-H70-SENTIMENTO-INSTITUICAO-SOBRENOME — instituição + sobrenome sem NER pago', () => {
  it('redige instituição + sobrenome conhecido com gênero incompatível', () => {
    expect(redactBasicPii('banco silva, insatisfeita com o atendimento.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('loja silva, insatisfeito com a entrega.')).not.toContain('loja silva');
    expect(redactBasicPii('clínica silva, insatisfeito com o atendimento.')).not.toContain(
      'clínica silva',
    );
    expect(redactBasicPii('hospital silva, insatisfeita com o atendimento.')).not.toContain(
      'hospital silva',
    );
    expect(redactBasicPii('banco da silva, insatisfeita com o atendimento.')).not.toContain(
      'banco da silva',
    );
    expect(redactBasicPii('agência silva, cliente insatisfeito com o atendimento.')).not.toContain(
      'agência silva',
    );
    const estado = redactBasicPii('banco silva ficou insatisfeita com o atendimento.');
    expect(estado).not.toContain('banco');
    expect(estado).not.toContain('silva');
    expect(estado).toContain('insatisfeita');
    expect(redactBasicPii('loja silva ficou insatisfeito com a entrega.')).not.toContain('silva');
  });

  it('redige concordante com contexto forte de pessoa', () => {
    expect(
      redactBasicPii('banco silva, cliente insatisfeito com o atendimento.'),
    ).not.toContain('banco silva');
    expect(redactBasicPii('loja silva, cliente insatisfeita com a entrega.')).not.toContain(
      'loja silva',
    );
    expect(redactBasicPii('cliente banco silva, insatisfeito com o atendimento.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('contato loja silva pediu retorno ontem.')).not.toContain(
      'loja silva',
    );
    expect(redactBasicPii('oi banco silva, pode entregar amanhã?')).not.toContain('banco silva');
    expect(redactBasicPii('obrigada, loja silva.')).not.toContain('loja silva');
    expect(
      redactBasicPii('banco silva santos, insatisfeito com o atendimento.'),
    ).not.toContain('silva santos');
    const estado = redactBasicPii('loja silva santos ficou insatisfeita com a entrega.');
    expect(estado).not.toContain('silva');
    expect(estado).toContain('insatisfeita');
  });

  it('falso positivo: gênero concordante puro e frase institucional preservados', () => {
    expect(redactBasicPii('cliente banco central, insatisfeito com o atendimento.')).toContain(
      'banco central',
    );
    expect(redactBasicPii('oi loja parceira, pode entregar amanhã?')).toContain('loja parceira');
    expect(redactBasicPii('banco silva, insatisfeito com o atendimento.')).toContain(
      'banco silva',
    );
    expect(redactBasicPii('loja silva, insatisfeita com a entrega.')).toContain('loja silva');
    expect(redactBasicPii('clínica silva, insatisfeita com o atendimento.')).toContain(
      'clínica silva',
    );
    expect(redactBasicPii('hospital silva, insatisfeito com o atendimento.')).toContain(
      'hospital silva',
    );
    expect(redactBasicPii('banco central, insatisfeita com o atendimento.')).toContain(
      'banco central',
    );
    expect(redactBasicPii('agência central, insatisfeito com o atendimento.')).toContain(
      'agência central',
    );
    expect(redactBasicPii('loja parceira, insatisfeito com a entrega.')).toContain(
      'loja parceira',
    );
    expect(redactBasicPii('o banco aprovou o crédito.')).toContain('banco');
  });
});

describe('DSP-H70-SENTIMENTO-OBJETO-SOBRENOME — objeto + sobrenome sem NER pago', () => {
  it('redige objeto + sobrenome conhecido com contexto forte de pessoa', () => {
    expect(redactBasicPii('carro silva, insatisfeita com o atendimento.')).not.toContain(
      'carro silva',
    );
    expect(redactBasicPii('conta silva, insatisfeito com o atendimento.')).not.toContain(
      'conta silva',
    );
    expect(redactBasicPii('tela silva, insatisfeito com o atendimento.')).not.toContain(
      'tela silva',
    );
    expect(redactBasicPii('valor silva, insatisfeita com o atendimento.')).not.toContain(
      'valor silva',
    );
    expect(redactBasicPii('portão silva, insatisfeita com o atendimento.')).not.toContain(
      'portão silva',
    );
    expect(redactBasicPii('carro silva, cliente insatisfeito com o atendimento.')).not.toContain(
      'carro silva',
    );
    expect(redactBasicPii('cliente conta silva, insatisfeita com o atendimento.')).not.toContain(
      'conta silva',
    );
    expect(redactBasicPii('oi carro silva, pode entregar amanhã?')).not.toContain('carro silva');
    expect(redactBasicPii('carro silva santos, insatisfeito com o atendimento.')).not.toContain(
      'silva santos',
    );
    expect(redactBasicPii('carro silva pediu retorno ontem.')).not.toContain('carro silva');
    const estado = redactBasicPii('conta silva ficou insatisfeito com o atendimento.');
    expect(estado).not.toContain('conta');
    expect(estado).not.toContain('silva');
    expect(estado).toContain('insatisfeito');
  });

  it('falso positivo: concordante puro e frase de objeto preservados', () => {
    expect(redactBasicPii('carro silva, insatisfeito com o atendimento.')).toContain(
      'carro silva',
    );
    expect(redactBasicPii('conta silva, insatisfeita com o atendimento.')).toContain(
      'conta silva',
    );
    expect(redactBasicPii('tela silva, insatisfeita com o atendimento.')).toContain('tela silva');
    expect(redactBasicPii('valor silva, insatisfeito com o atendimento.')).toContain(
      'valor silva',
    );
    expect(redactBasicPii('portão silva, insatisfeito com o atendimento.')).toContain(
      'portão silva',
    );
    expect(redactBasicPii('cliente carro novo, insatisfeito com o atendimento.')).toContain(
      'carro novo',
    );
    expect(redactBasicPii('oi tela inicial, pode entregar amanhã?')).toContain('tela inicial');
    expect(redactBasicPii('carro central, insatisfeita com o atendimento.')).toContain(
      'carro central',
    );
    expect(redactBasicPii('o carro ficou pronto ontem.')).toContain('carro');
  });
});

describe('DSP-H70-SENTIMENTO-SOBRENOME-FORA-LISTA — sobrenome fora da lista sem NER pago', () => {
  it('redige cabeça comum/ambígua + sobrenome fora da lista com contexto forte', () => {
    // Gênero divergente prova pessoa mesmo sem sobrenome conhecido.
    expect(redactBasicPii('carro quaresma, insatisfeita com o atendimento.')).not.toContain(
      'carro quaresma',
    );
    expect(redactBasicPii('conta quaresma, insatisfeito com o atendimento.')).not.toContain(
      'conta quaresma',
    );
    expect(redactBasicPii('banco quaresma, insatisfeita com o atendimento.')).not.toContain(
      'banco quaresma',
    );
    expect(redactBasicPii('loja quaresma, insatisfeito com a entrega.')).not.toContain(
      'loja quaresma',
    );
    // Cláusula/rótulo/vocativo de cliente e verbo de pessoa.
    expect(redactBasicPii('carro quaresma, cliente insatisfeito com o atendimento.')).not.toContain(
      'carro quaresma',
    );
    expect(redactBasicPii('cliente carro quaresma, insatisfeito com o atendimento.')).not.toContain(
      'carro quaresma',
    );
    expect(redactBasicPii('oi carro quaresma, pode entregar amanhã?')).not.toContain(
      'carro quaresma',
    );
    expect(redactBasicPii('carro quaresma pediu retorno ontem.')).not.toContain('carro quaresma');
    // Dois sobrenomes candidatos e estado com gênero divergente.
    expect(redactBasicPii('carro quaresma xavier, insatisfeito com o atendimento.')).not.toContain(
      'quaresma xavier',
    );
    const estado = redactBasicPii('conta quaresma ficou insatisfeito com o atendimento.');
    expect(estado).not.toContain('conta');
    expect(estado).not.toContain('quaresma');
    expect(estado).toContain('insatisfeito');
    // Cabeça ambígua + sobrenome fora da lista, como já valia p/ conhecido.
    expect(redactBasicPii('casa quaresma, insatisfeita com o atendimento.')).not.toContain(
      'casa quaresma',
    );
    expect(redactBasicPii('branco quaresma, insatisfeito com o atendimento.')).not.toContain(
      'branco quaresma',
    );
  });

  it('falso positivo: concordante puro e descritor comum preservados', () => {
    expect(redactBasicPii('carro quaresma, insatisfeito com o atendimento.')).toContain(
      'carro quaresma',
    );
    expect(redactBasicPii('conta quaresma, insatisfeita com o atendimento.')).toContain(
      'conta quaresma',
    );
    expect(redactBasicPii('banco quaresma, insatisfeito com o atendimento.')).toContain(
      'banco quaresma',
    );
    expect(redactBasicPii('cliente carro novo, insatisfeito com o atendimento.')).toContain(
      'carro novo',
    );
    expect(redactBasicPii('cliente banco central, insatisfeito com o atendimento.')).toContain(
      'banco central',
    );
    expect(redactBasicPii('oi tela inicial, pode entregar amanhã?')).toContain('tela inicial');
    expect(redactBasicPii('carro central, insatisfeita com o atendimento.')).toContain(
      'carro central',
    );
    expect(redactBasicPii('conta vencida, insatisfeito com o atendimento.')).toContain(
      'conta vencida',
    );
    expect(redactBasicPii('valor aprovado, insatisfeita com o atendimento.')).toContain(
      'valor aprovado',
    );
    expect(redactBasicPii('casa bonita, insatisfeita com o atendimento.')).toContain(
      'casa bonita',
    );
    expect(redactBasicPii('loja parceira, insatisfeito com a entrega.')).toContain(
      'loja parceira',
    );
  });
});

describe('DSP-H70-SENTIMENTO-DESCRITOR-COMUM — descritor fora da stoplist sem NER pago', () => {
  it('falso positivo: descritor comum preservado mesmo com contexto forte', () => {
    // Gênero divergente, rótulo/vocativo de cliente e dois descritores
    // não provam pessoa quando o token é descritor do domínio.
    expect(redactBasicPii('carro híbrido, insatisfeita com o atendimento.')).toContain(
      'carro híbrido',
    );
    expect(redactBasicPii('cliente carro híbrido, insatisfeito com o atendimento.')).toContain(
      'carro híbrido',
    );
    expect(redactBasicPii('oi carro híbrido, pode entregar amanhã?')).toContain('carro híbrido');
    expect(redactBasicPii('carro híbrido flex, insatisfeito com o atendimento.')).toContain(
      'carro híbrido flex',
    );
    expect(redactBasicPii('conta conjunta, insatisfeito com o atendimento.')).toContain(
      'conta conjunta',
    );
    expect(redactBasicPii('cliente conta conjunta, insatisfeita com o atendimento.')).toContain(
      'conta conjunta',
    );
    expect(redactBasicPii('loja virtual, insatisfeito com a entrega.')).toContain('loja virtual');
    expect(redactBasicPii('banco estatal, insatisfeita com o atendimento.')).toContain(
      'banco estatal',
    );
    expect(redactBasicPii('casa alugada, insatisfeita com o atendimento.')).toContain(
      'casa alugada',
    );
    expect(redactBasicPii('valor total, insatisfeita com o atendimento.')).toContain(
      'valor total',
    );
    expect(redactBasicPii('tela trincada, insatisfeito com o atendimento.')).toContain(
      'tela trincada',
    );
    expect(redactBasicPii('carro blindado, cliente insatisfeito com o atendimento.')).toContain(
      'carro blindado',
    );
    expect(redactBasicPii('conta salário, insatisfeito com o atendimento.')).toContain(
      'conta salário',
    );
    expect(redactBasicPii('loja física, insatisfeito com a entrega.')).toContain('loja física');
    expect(redactBasicPii('valor líquido, insatisfeita com o atendimento.')).toContain(
      'valor líquido',
    );
    expect(redactBasicPii('carro híbrido pediu retorno ontem.')).toContain('carro híbrido');
  });

  it('sobrenome com sufixo de descritor segue redigido com contexto forte', () => {
    expect(redactBasicPii('carro prado, insatisfeita com o atendimento.')).not.toContain(
      'carro prado',
    );
    expect(redactBasicPii('conta veloso, insatisfeito com o atendimento.')).not.toContain(
      'conta veloso',
    );
    expect(redactBasicPii('loja valente, insatisfeito com a entrega.')).not.toContain(
      'loja valente',
    );
    expect(redactBasicPii('carro delgado, cliente insatisfeito com o atendimento.')).not.toContain(
      'carro delgado',
    );
    expect(redactBasicPii('carro quaresma, insatisfeita com o atendimento.')).not.toContain(
      'carro quaresma',
    );
  });
});

describe('DSP-H70-SENTIMENTO-SOBRENOME-SUFIXO — sobrenome de sufixo fora da lista sem NER pago', () => {
  it('sobrenome real com sufixo de descritor redigido com contexto forte', () => {
    // Sufixo -ado/-oso/-osa/-ente/-ante/-ido/-ada concordando com a
    // cabeça não é descritor quando o token é sobrenome conhecido:
    // gênero divergente, rótulo/vocativo, verbo de pessoa e cabeça
    // ambígua provam pessoa como nos demais sobrenomes.
    expect(redactBasicPii('carro amado, insatisfeita com o atendimento.')).not.toContain(
      'carro amado',
    );
    expect(redactBasicPii('banco casado, insatisfeita com o atendimento.')).not.toContain(
      'banco casado',
    );
    expect(redactBasicPii('carro raposo, insatisfeita com o atendimento.')).not.toContain(
      'carro raposo',
    );
    expect(redactBasicPii('conta lustosa, insatisfeito com o atendimento.')).not.toContain(
      'conta lustosa',
    );
    expect(redactBasicPii('banco clemente, insatisfeita com o atendimento.')).not.toContain(
      'banco clemente',
    );
    expect(redactBasicPii('loja amarante, insatisfeito com a entrega.')).not.toContain(
      'loja amarante',
    );
    expect(redactBasicPii('carro candido, insatisfeita com o atendimento.')).not.toContain(
      'carro candido',
    );
    expect(redactBasicPii('loja estrada, insatisfeito com a entrega.')).not.toContain(
      'loja estrada',
    );
    expect(redactBasicPii('cliente carro morgado, insatisfeito com o atendimento.')).not.toContain(
      'carro morgado',
    );
    expect(redactBasicPii('oi carro penteado, pode entregar amanhã?')).not.toContain(
      'carro penteado',
    );
    expect(redactBasicPii('carro fragoso pediu retorno ontem.')).not.toContain('carro fragoso');
    expect(redactBasicPii('casa estrada, insatisfeita com o atendimento.')).not.toContain(
      'casa estrada',
    );
  });

  it('descritor comum de sufixo segue preservado com contexto forte', () => {
    expect(redactBasicPii('carro híbrido, insatisfeita com o atendimento.')).toContain(
      'carro híbrido',
    );
    expect(redactBasicPii('carro blindado, cliente insatisfeito com o atendimento.')).toContain(
      'carro blindado',
    );
    expect(redactBasicPii('casa alugada, insatisfeita com o atendimento.')).toContain(
      'casa alugada',
    );
    expect(redactBasicPii('carro dourado, insatisfeita com o atendimento.')).toContain(
      'carro dourado',
    );
    expect(redactBasicPii('conta conjunta, insatisfeito com o atendimento.')).toContain(
      'conta conjunta',
    );
  });
});

describe('DSP-H70-SENTIMENTO-CONCORDANTE-PURO — concordante com contexto de pessoa sem NER pago', () => {
  it('redige concordante com aposto/rótulo/continuação de pessoa', () => {
    // Aposto de pessoa depois do sentimento concordante.
    expect(redactBasicPii('banco silva, insatisfeito, cliente antigo.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('loja silva, insatisfeita, cliente antiga.')).not.toContain(
      'loja silva',
    );
    expect(redactBasicPii('carro silva, insatisfeito, titular da conta.')).not.toContain(
      'carro silva',
    );
    // Rótulo de pessoa antes da cabeça comum + sobrenome.
    expect(redactBasicPii('senhor banco silva, insatisfeito com o atendimento.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('dona loja silva, insatisfeita com a entrega.')).not.toContain(
      'loja silva',
    );
    expect(redactBasicPii('paciente clínica silva, insatisfeita com o atendimento.')).not.toContain(
      'clínica silva',
    );
    expect(redactBasicPii('assinante loja silva, insatisfeita com a entrega.')).not.toContain(
      'loja silva',
    );
    // Continuação: verbo exclusivamente de pessoa (qualquer cabeça) e
    // verbo de pessoa depois de objeto (objeto não pede/reclama).
    expect(redactBasicPii('banco silva, insatisfeito, chorou na ligação.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('carro silva, insatisfeito e pediu retorno.')).not.toContain(
      'carro silva',
    );
    expect(
      redactBasicPii('conta silva, insatisfeita com o atendimento e reclamou do prazo.'),
    ).not.toContain('conta silva');
    expect(redactBasicPii('carro quaresma, insatisfeito e pediu retorno.')).not.toContain(
      'carro quaresma',
    );
  });

  it('intensificador/sentimento ampliado não apaga a prova de gênero divergente', () => {
    expect(redactBasicPii('banco silva, muito insatisfeita com o atendimento.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('loja silva, bastante satisfeito com a entrega.')).not.toContain(
      'loja silva',
    );
    expect(redactBasicPii('banco silva, revoltada com o atendimento.')).not.toContain(
      'banco silva',
    );
    expect(redactBasicPii('carro silva, nervosa com o atendimento.')).not.toContain('carro silva');
    expect(redactBasicPii('loja silva, frustrado com a entrega.')).not.toContain('loja silva');
    const estado = redactBasicPii('banco silva ficou muito insatisfeita com o atendimento.');
    expect(estado).not.toContain('banco');
    expect(estado).not.toContain('silva');
    expect(estado).toContain('insatisfeita');
    const estadoAmpliado = redactBasicPii('conta silva ficou revoltado com o atendimento.');
    expect(estadoAmpliado).not.toContain('conta');
    expect(estadoAmpliado).not.toContain('silva');
  });

  it('falso positivo: concordante puro e frase comum seguem preservados', () => {
    expect(redactBasicPii('banco silva, insatisfeito com o atendimento.')).toContain(
      'banco silva',
    );
    expect(redactBasicPii('loja silva, insatisfeita com a entrega.')).toContain('loja silva');
    expect(redactBasicPii('carro silva, insatisfeito com o atendimento.')).toContain(
      'carro silva',
    );
    expect(redactBasicPii('banco silva, muito insatisfeito com o atendimento.')).toContain(
      'banco silva',
    );
    expect(redactBasicPii('banco silva, revoltado com o atendimento.')).toContain('banco silva');
    // Instituição pode pedir/reclamar: continuação comum não prova pessoa.
    expect(redactBasicPii('banco silva, insatisfeito e pediu retorno.')).toContain('banco silva');
    expect(redactBasicPii('loja silva, insatisfeita e reclamou do prazo.')).toContain(
      'loja silva',
    );
    expect(redactBasicPii('banco central, insatisfeito e pediu retorno.')).toContain(
      'banco central',
    );
    expect(redactBasicPii('cliente banco central, insatisfeito, cliente antigo.')).toContain(
      'banco central',
    );
    expect(redactBasicPii('carro novo, insatisfeito e pediu retorno.')).toContain('carro novo');
    expect(redactBasicPii('loja parceira, insatisfeita e reclamou do prazo.')).toContain(
      'loja parceira',
    );
    // Estado concordante: sobrenome solto sai, cabeça comum fica.
    const estado = redactBasicPii('banco silva está insatisfeito com o atendimento.');
    expect(estado).not.toContain('silva');
    expect(estado).toContain('banco');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-AMBIGUO — prenome ambíguo solto com sentimento ampliado', () => {
  it('redige prenome ambíguo solto antes de cláusula de sentimento ampliado/intensificado', () => {
    expect(redactBasicPii('clara, revoltada com o atendimento.')).not.toContain('clara');
    expect(redactBasicPii('rosa, muito chateada com a entrega.')).not.toContain('rosa');
    expect(redactBasicPii('vitória, frustrada com o prazo.')).not.toContain('vitória');
    expect(redactBasicPii('esperança, bastante preocupada com a entrega.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('marco, revoltado com o atendimento.')).not.toContain('marco');
    expect(redactBasicPii('clara, muito insatisfeita com o atendimento.')).not.toContain('clara');
    expect(redactBasicPii('marco, cliente revoltado com o atendimento.')).not.toContain('marco');
  });

  it('redige prenome ambíguo solto antes de estado com sentimento ampliado/intensificado', () => {
    expect(redactBasicPii('clara ficou revoltada com o atendimento.')).not.toContain('clara');
    expect(redactBasicPii('a rosa ficou muito chateada com a entrega.')).not.toContain('rosa');
    expect(redactBasicPii('vitória está frustrada com o prazo.')).not.toContain('vitória');
    expect(redactBasicPii('esperança segue preocupada com a entrega.')).not.toContain('esperança');
    expect(redactBasicPii('marco ficou bastante irritado com o atendimento.')).not.toContain(
      'marco',
    );
    expect(redactBasicPii('clara ficou muito insatisfeita com o atendimento.')).not.toContain(
      'clara',
    );
  });

  it('falso positivo: palavra comum segue preservada', () => {
    expect(redactBasicPii('a explicação ficou clara para o cliente.')).toContain('clara');
    expect(redactBasicPii('a resposta clara ficou registrada.')).toContain('resposta clara');
    expect(redactBasicPii('a cor rosa ficou registrada no cadastro.')).toContain('cor rosa');
    expect(redactBasicPii('o marco legal ficou registrado.')).toContain('marco legal');
    expect(redactBasicPii('a vitória ficou registrada no histórico.')).toContain('vitória');
    expect(redactBasicPii('a esperança ficou registrada na ata.')).toContain('esperança');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-CONTEXTO — prenome ambíguo em contexto de interação', () => {
  it('redige prenome ambíguo após verbo de interação com/para/pela', () => {
    expect(redactBasicPii('falei com a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('conversei com a rosa sobre o prazo.')).not.toContain('rosa');
    expect(redactBasicPii('liguei para a vitória hoje.')).not.toContain('vitória');
    expect(redactBasicPii('liguei pra esperança agora.')).not.toContain('esperança');
    expect(redactBasicPii('conversei com marco ontem.')).not.toContain('marco');
    expect(redactBasicPii('perguntei pela clara na ligação.')).not.toContain('clara');
    expect(redactBasicPii('procurei o marco hoje.')).not.toContain('marco');
    expect(redactBasicPii('encontrei a rosa ontem.')).not.toContain('rosa');
  });

  it('redige clara após falei/comentei de/sobre, sem contexto de sentimento', () => {
    expect(redactBasicPii('falei da clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('comentei sobre a clara hoje.')).not.toContain('clara');
    expect(redactBasicPii('mencionei a clara na reunião.')).not.toContain('clara');
  });

  it('falso positivo: abstrato/comum em contexto parecido segue preservado', () => {
    expect(redactBasicPii('falei da vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('falei do marco legal ontem.')).toContain('marco legal');
    expect(redactBasicPii('falei da esperança de fechar hoje.')).toContain('esperança');
    expect(redactBasicPii('falei da cor rosa ontem.')).toContain('cor rosa');
    expect(redactBasicPii('falei da explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('falei da clara explicação ontem.')).toContain('clara explicação');
    expect(redactBasicPii('falei com a equipe ontem.')).toContain('equipe');
    expect(redactBasicPii('liguei para a loja hoje.')).toContain('loja');
    expect(redactBasicPii('perguntei pelo marco legal na reunião.')).toContain('marco legal');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ESCRITA — prenome ambíguo em contexto de escrita', () => {
  it('redige prenome ambíguo após escrevi/mandei/enviei/respondi', () => {
    expect(redactBasicPii('escrevi para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('mandei mensagem para a rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('enviei mensagem pra esperança agora.')).not.toContain('esperança');
    expect(redactBasicPii('mandei e-mail para a vitória hoje.')).not.toContain('vitória');
    expect(redactBasicPii('escrevi pra marco ontem.')).not.toContain('marco');
    expect(redactBasicPii('respondi à clara hoje.')).not.toContain('clara');
    expect(redactBasicPii('enviei whatsapp para a clara sobre o prazo.')).not.toContain('clara');
  });

  it('falso positivo: comum/abstrato em contexto de escrita segue preservado', () => {
    expect(redactBasicPii('escrevi para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('mandei mensagem para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('mandei mensagem sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('escrevi sobre a esperança de fechar hoje.')).toContain('esperança');
    expect(redactBasicPii('mandei e-mail sobre o marco legal ontem.')).toContain('marco legal');
    expect(redactBasicPii('escrevi a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('enviei a clara explicação ontem.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-DIGITACAO — prenome ambíguo em digitação/chamada por canal', () => {
  it('redige prenome ambíguo após digitei/chamei no whatsapp', () => {
    expect(redactBasicPii('digitei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('digitei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('digitei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('chamei no whatsapp a rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('chamei pelo zap a vitória ontem.')).not.toContain('vitória');
    expect(redactBasicPii('chamei a rosa no whatsapp hoje.')).not.toContain('rosa');
    expect(redactBasicPii('chamei o marco ontem.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato em digitação/chamada segue preservado', () => {
    expect(redactBasicPii('digitei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('chamei no whatsapp a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('digitei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('chamei o marco legal ontem.')).toContain('marco legal');
    expect(redactBasicPii('digitei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('chamei a clara explicação ontem.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-TECLADO — prenome ambíguo após teclei', () => {
  it('redige prenome ambíguo destinatário de teclei por canal', () => {
    expect(redactBasicPii('teclei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('teclei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('teclei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('teclei pelo zap a vitória ontem.')).not.toContain('vitória');
    expect(redactBasicPii('teclei pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após teclei segue preservado', () => {
    expect(redactBasicPii('teclei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('teclei no whatsapp para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('teclei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('teclei sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('teclei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('teclei a clara explicação ontem.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-POSTAGEM — prenome ambíguo após postei/compartilhei', () => {
  it('redige prenome ambíguo destinatário de postagem/compartilhamento', () => {
    expect(redactBasicPii('postei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('postei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('postei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('compartilhei com a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('compartilhei com o marco hoje.')).not.toContain('marco');
    expect(redactBasicPii('compartilhei no whatsapp com a vitória ontem.')).not.toContain(
      'vitória',
    );
  });

  it('falso positivo: comum/abstrato após postei/compartilhei segue preservado', () => {
    expect(redactBasicPii('postei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('compartilhei com a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('postei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('compartilhei sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('postei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('compartilhei a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-PUBLICACAO — prenome ambíguo após publiquei/encaminhei', () => {
  it('redige prenome ambíguo destinatário de publicação/encaminhamento', () => {
    expect(redactBasicPii('publiquei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('publiquei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('publiquei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('encaminhei para a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('encaminhei mensagem pra marco hoje.')).not.toContain('marco');
    expect(redactBasicPii('encaminhei no whatsapp para a vitória ontem.')).not.toContain(
      'vitória',
    );
  });

  it('falso positivo: comum/abstrato após publiquei/encaminhei segue preservado', () => {
    expect(redactBasicPii('publiquei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('encaminhei para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('publiquei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('encaminhei sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('publiquei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('encaminhei a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ANUNCIO — prenome ambíguo após anunciei/transmiti', () => {
  it('redige prenome ambíguo destinatário de anúncio/transmissão', () => {
    expect(redactBasicPii('anunciei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('anunciei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('anunciei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('transmiti para a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('transmiti mensagem pra marco hoje.')).not.toContain('marco');
    expect(redactBasicPii('transmiti no whatsapp para a vitória ontem.')).not.toContain(
      'vitória',
    );
  });

  it('falso positivo: comum/abstrato após anunciei/transmiti segue preservado', () => {
    expect(redactBasicPii('anunciei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('transmiti para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('anunciei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('transmiti sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('anunciei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('transmiti a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-SINAL — prenome ambíguo após sinalizei/comunicou', () => {
  it('redige prenome ambíguo destinatário de sinal/comunicado', () => {
    expect(redactBasicPii('sinalizei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('sinalizei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('sinalizei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('sinalizou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('comunicou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('comunicou mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após sinalizei/comunicou segue preservado', () => {
    expect(redactBasicPii('sinalizei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('comunicou para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('sinalizei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('comunicou sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('sinalizei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('comunicou a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-INFORMADO — prenome ambíguo após informei/notificou', () => {
  it('redige prenome ambíguo destinatário de informação/notificação', () => {
    expect(redactBasicPii('informei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('informei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('informei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('informou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('notificou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('notificou mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após informei/notificou segue preservado', () => {
    expect(redactBasicPii('informei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('notificou para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('informei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('notificou sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('informei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('notificou a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-RELATO — prenome ambíguo após relatei/participou', () => {
  it('redige prenome ambíguo destinatário de relato/participação', () => {
    expect(redactBasicPii('relatei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('relatei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('relatei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('relatou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('participou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('participou mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após relatei/participou segue preservado', () => {
    expect(redactBasicPii('relatei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('participou para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('relatei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('participou sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('relatei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('participou a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-DESCRICAO — prenome ambíguo após descrevi/narraram', () => {
  it('redige prenome ambíguo destinatário de descrição/narração', () => {
    expect(redactBasicPii('descrevi para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('descrevi mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('descrevi no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('descreveu a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('narraram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('narraram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após descrevi/narraram segue preservado', () => {
    expect(redactBasicPii('descrevi para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('narraram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('descrevi sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('narraram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('descrevi a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('narraram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-EXPLICACAO — prenome ambíguo após expliquei/contaram', () => {
  it('redige prenome ambíguo destinatário de explicação/contagem', () => {
    expect(redactBasicPii('expliquei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('expliquei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('expliquei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('explicou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('contaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('contaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após expliquei/contaram segue preservado', () => {
    expect(redactBasicPii('expliquei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('contaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('expliquei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('contaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('expliquei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('contaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-DEMONSTRACAO — prenome ambíguo após demonstrei/apresentaram', () => {
  it('redige prenome ambíguo destinatário de demonstração/apresentação', () => {
    expect(redactBasicPii('demonstrei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('demonstrei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('demonstrei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('demonstrou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('apresentaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('apresentaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após demonstrei/apresentaram segue preservado', () => {
    expect(redactBasicPii('demonstrei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('apresentaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('demonstrei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('apresentaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('demonstrei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('apresentaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-MOSTRA — prenome ambíguo após mostrei/exibiram', () => {
  it('redige prenome ambíguo destinatário de mostra/exibição', () => {
    expect(redactBasicPii('mostrei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('mostrei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('mostrei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('mostrou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('exibiram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('exibiram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após mostrei/exibiram segue preservado', () => {
    expect(redactBasicPii('mostrei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('exibiram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('mostrei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('exibiram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('mostrei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('exibiram a clara explicação ontem.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ENTREGA — prenome ambíguo após entreguei/entregaram', () => {
  it('redige prenome ambíguo destinatário de entrega', () => {
    expect(redactBasicPii('entreguei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('entreguei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('entreguei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('entregou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('entregaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('entregaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após entreguei/entregaram segue preservado', () => {
    expect(redactBasicPii('entreguei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('entregaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('entreguei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('entregaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('entreguei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('entregaram a clara explicação ontem.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ENCAMINHO — prenome ambíguo após encaminhou/encaminharam', () => {
  it('redige prenome ambíguo destinatário de encaminhamento', () => {
    expect(redactBasicPii('encaminhou para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('encaminhou mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('encaminhou no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('encaminhou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('encaminharam a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('encaminharam mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após encaminhou/encaminharam segue preservado', () => {
    expect(redactBasicPii('encaminhou para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('encaminharam para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('encaminhou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('encaminharam sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('encaminhou a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('encaminharam a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-REPASSE — prenome ambíguo após repassou/repassaram', () => {
  it('redige prenome ambíguo destinatário de repasse', () => {
    expect(redactBasicPii('repassou para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('repassou mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('repassou no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('repassou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('repassaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('repassaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após repassou/repassaram segue preservado', () => {
    expect(redactBasicPii('repassou para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('repassaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('repassou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('repassaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('repassou a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('repassaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-AVISO — prenome ambíguo após avisei/alertei', () => {
  it('redige prenome ambíguo destinatário de aviso/alerta', () => {
    expect(redactBasicPii('avisei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('avisei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('avisei a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('alertei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('alertou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('avisou mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após avisei/alertei segue preservado', () => {
    expect(redactBasicPii('avisei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('alertei para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('avisei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('alertou sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('avisei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('alertei a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-COMUNICADO — prenome ambíguo após comuniquei/notifiquei', () => {
  it('redige prenome ambíguo destinatário de comunicado/notificação', () => {
    expect(redactBasicPii('comuniquei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('comuniquei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('comuniquei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('notifiquei a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('notifiquei mensagem pra marco hoje.')).not.toContain('marco');
    expect(redactBasicPii('notifiquei no whatsapp para a vitória ontem.')).not.toContain(
      'vitória',
    );
  });

  it('falso positivo: comum/abstrato após comuniquei/notifiquei segue preservado', () => {
    expect(redactBasicPii('comuniquei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('notifiquei para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('comuniquei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('notifiquei sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('comuniquei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('notifiquei a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-DIVULGACAO — prenome ambíguo após divulguei/repassei', () => {
  it('redige prenome ambíguo destinatário de divulgação/repasse', () => {
    expect(redactBasicPii('divulguei para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('divulguei mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('divulguei no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('repassei para a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('repassei mensagem pra marco hoje.')).not.toContain('marco');
    expect(redactBasicPii('repassei no whatsapp para a vitória ontem.')).not.toContain(
      'vitória',
    );
  });

  it('falso positivo: comum/abstrato após divulguei/repassei segue preservado', () => {
    expect(redactBasicPii('divulguei para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('repassei para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('divulguei sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('repassei sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('divulguei a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('repassei a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-POSTEI — prenome ambíguo após postou/postaram', () => {
  it('redige prenome ambíguo destinatário de postagem', () => {
    expect(redactBasicPii('postou para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('postou mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('postou no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('postou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('postaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('postaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após postou/postaram segue preservado', () => {
    expect(redactBasicPii('postou para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('postaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('postou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('postaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('postou a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('postaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-PUBLIQUEI — prenome ambíguo após publicou/publicaram', () => {
  it('redige prenome ambíguo destinatário de publicação', () => {
    expect(redactBasicPii('publicou para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('publicou mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('publicou no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('publicou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('publicaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('publicaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após publicou/publicaram segue preservado', () => {
    expect(redactBasicPii('publicou para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('publicaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('publicou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('publicaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('publicou a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('publicaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-DIVULGUEI — prenome ambíguo após divulgou/divulgaram', () => {
  it('redige prenome ambíguo destinatário de divulgação', () => {
    expect(redactBasicPii('divulgou para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('divulgou mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('divulgou no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('divulgou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('divulgaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('divulgaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após divulgou/divulgaram segue preservado', () => {
    expect(redactBasicPii('divulgou para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('divulgaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('divulgou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('divulgaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('divulgou a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('divulgaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ANUNCIEI — prenome ambíguo após anunciou/anunciaram', () => {
  it('redige prenome ambíguo destinatário de anúncio', () => {
    expect(redactBasicPii('anunciou para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('anunciou mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('anunciou no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('anunciou a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('anunciaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('anunciaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após anunciou/anunciaram segue preservado', () => {
    expect(redactBasicPii('anunciou para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('anunciaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('anunciou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('anunciaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('anunciou a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('anunciaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-AVISEI — prenome ambíguo após avisaram', () => {
  it('redige prenome ambíguo destinatário de aviso', () => {
    expect(redactBasicPii('avisaram para a clara ontem.')).not.toContain('clara');
    expect(redactBasicPii('avisaram mensagem pra rosa hoje.')).not.toContain('rosa');
    expect(redactBasicPii('avisaram no whatsapp para a esperança agora.')).not.toContain(
      'esperança',
    );
    expect(redactBasicPii('avisaram a rosa ontem.')).not.toContain('rosa');
    expect(redactBasicPii('avisaram mensagem pra marco hoje.')).not.toContain('marco');
  });

  it('falso positivo: comum/abstrato após avisaram segue preservado', () => {
    expect(redactBasicPii('avisaram para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('avisaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('avisaram sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('avisaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('avisaram a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('avisaram a clara explicação ontem.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-PLURAIS — prenome ambíguo após plurais correlatos', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita no plural', () => {
    const frases = [
      'escreveram para a clara ontem.',
      'mandaram mensagem pra rosa hoje.',
      'enviaram no whatsapp para a esperança agora.',
      'responderam a rosa ontem.',
      'retornaram mensagem pra marco hoje.',
      'digitaram para a clara ontem.',
      'teclaram para a rosa hoje.',
      'transmitiram para a clara ontem.',
      'comunicaram a rosa hoje.',
      'notificaram para a esperança agora.',
      'alertaram a rosa ontem.',
      'sinalizaram mensagem pra marco hoje.',
      'informaram para a clara ontem.',
      'relataram a rosa hoje.',
      'participaram para a esperança agora.',
      'descreveram a rosa ontem.',
      'explicaram mensagem pra marco hoje.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação no plural', () => {
    const frases = [
      'compartilharam com a rosa ontem.',
      'chamaram no whatsapp a rosa hoje.',
      'digitaram no whatsapp a clara agora.',
      'teclaram pelo whatsapp a esperança ontem.',
      'perguntaram pela clara ontem.',
      'procuraram pelo marco hoje.',
      'encontraram a rosa ontem.',
      'conheceram a esperança hoje.',
      'atenderam o marco agora.',
      'ajudaram a clara ontem.',
      'chamaram a rosa hoje.',
      'falaram da clara ontem.',
      'conversaram sobre a clara hoje.',
      'comentaram da clara agora.',
      'mencionaram a clara ontem.',
      'citaram a clara hoje.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após plurais segue preservado', () => {
    expect(redactBasicPii('escreveram para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('mandaram para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('enviaram sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('comunicaram sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('explicaram a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('informaram a clara explicação hoje.')).toContain(
      'clara explicação',
    );
    expect(redactBasicPii('compartilharam com a equipe ontem.')).toContain('equipe');
    expect(redactBasicPii('falaram da vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('mencionaram a clara explicação hoje.')).toContain(
      'clara explicação',
    );
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-TERCEIRA — prenome ambíguo após terceira pessoa', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita na terceira pessoa', () => {
    const frases = [
      'escreveu para a clara ontem.',
      'mandou mensagem pra rosa hoje.',
      'enviou no whatsapp para a esperança agora.',
      'respondeu a rosa ontem.',
      'retornou mensagem pra marco hoje.',
      'digitou para a clara ontem.',
      'teclou para a rosa hoje.',
      'transmitiu para a clara ontem.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação na terceira pessoa', () => {
    const frases = [
      'compartilhou com a rosa ontem.',
      'chamou no whatsapp a rosa hoje.',
      'digitou no whatsapp a clara agora.',
      'teclou pelo whatsapp a esperança ontem.',
      'falou com a clara ontem.',
      'conversou com a rosa hoje.',
      'ligou para a esperança agora.',
      'chamou para o marco hoje.',
      'perguntou para a clara ontem.',
      'perguntou pela clara ontem.',
      'procurou pelo marco hoje.',
      'encontrou a rosa ontem.',
      'conheceu a esperança hoje.',
      'atendeu o marco agora.',
      'ajudou a clara ontem.',
      'chamou a rosa hoje.',
      'falou da clara ontem.',
      'conversou sobre a clara hoje.',
      'comentou da clara agora.',
      'mencionou a clara ontem.',
      'citou a clara hoje.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após terceira pessoa segue preservado', () => {
    expect(redactBasicPii('escreveu para a loja ontem.')).toContain('loja');
    expect(redactBasicPii('mandou para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('enviou sobre a vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('transmitiu sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('respondeu a explicação clara ontem.')).toContain('clara');
    expect(redactBasicPii('digitou a clara explicação hoje.')).toContain('clara explicação');
    expect(redactBasicPii('compartilhou com a equipe ontem.')).toContain('equipe');
    expect(redactBasicPii('falou da vitória do time ontem.')).toContain('vitória');
    expect(redactBasicPii('mencionou a clara explicação hoje.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-FUTURO — prenome ambíguo após futuro/gerúndio', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita no futuro/gerúndio', () => {
    const frases = [
      'escreverei para a clara amanhã.',
      'mandará mensagem pra rosa depois.',
      'enviarão no whatsapp para a esperança amanhã.',
      'responderá a rosa depois.',
      'retornarei mensagem pra marco amanhã.',
      'digitando para a clara agora.',
      'teclará para a rosa amanhã.',
      'transmitindo para a clara agora.',
      'avisarei para a clara amanhã.',
      'publicarão para a rosa depois.',
      'encaminhando para a clara agora.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação no futuro/gerúndio', () => {
    const frases = [
      'compartilharei com a rosa amanhã.',
      'compartilhando com a clara agora.',
      'chamará no whatsapp a rosa depois.',
      'digitando no whatsapp a clara agora.',
      'falará com a clara amanhã.',
      'conversando com a rosa agora.',
      'ligará para a esperança depois.',
      'perguntarei para a clara amanhã.',
      'perguntando pela clara agora.',
      'procurará pelo marco depois.',
      'encontrará a rosa amanhã.',
      'conhecerá a esperança depois.',
      'atendendo o marco agora.',
      'ajudará a clara amanhã.',
      'chamando a rosa agora.',
      'falará da clara depois.',
      'conversará sobre a clara amanhã.',
      'comentando da clara agora.',
      'mencionará a clara depois.',
      'citando a clara agora.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após futuro/gerúndio segue preservado', () => {
    expect(redactBasicPii('escreverei para a loja amanhã.')).toContain('loja');
    expect(redactBasicPii('mandará para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('enviará sobre a vitória do time amanhã.')).toContain('vitória');
    expect(redactBasicPii('transmitindo sobre o marco legal agora.')).toContain('marco legal');
    expect(redactBasicPii('responderá a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('digitando a clara explicação agora.')).toContain('clara explicação');
    expect(redactBasicPii('compartilhará com a equipe amanhã.')).toContain('equipe');
    expect(redactBasicPii('falará da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('mencionará a clara explicação amanhã.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-PERIFRASTICO — prenome ambíguo após futuro perifrástico', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita no futuro perifrástico', () => {
    const frases = [
      'vou escrever para a clara amanhã.',
      'vai mandar mensagem pra rosa depois.',
      'vão enviar no whatsapp para a esperança amanhã.',
      'vamos responder a rosa depois.',
      'vou retornar mensagem pra marco amanhã.',
      'vai digitar para a clara depois.',
      'vão teclar para a rosa amanhã.',
      'vou transmitir para a clara depois.',
      'vai avisar para a clara amanhã.',
      'vão publicar para a rosa depois.',
      'vamos encaminhar para a clara amanhã.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação no futuro perifrástico', () => {
    const frases = [
      'vou compartilhar com a rosa amanhã.',
      'vai compartilhar com a clara depois.',
      'vão chamar no whatsapp a rosa depois.',
      'vou digitar no whatsapp a clara depois.',
      'vai falar com a clara amanhã.',
      'vamos conversar com a rosa depois.',
      'vai ligar para a esperança depois.',
      'vou perguntar para a clara amanhã.',
      'vai perguntar pela clara depois.',
      'vão procurar pelo marco depois.',
      'vai encontrar a rosa amanhã.',
      'vou conhecer a esperança depois.',
      'vamos atender o marco depois.',
      'vai ajudar a clara amanhã.',
      'vão chamar a rosa depois.',
      'vai falar da clara depois.',
      'vou conversar sobre a clara amanhã.',
      'vai comentar da clara depois.',
      'vão mencionar a clara depois.',
      'vou citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após futuro perifrástico segue preservado', () => {
    expect(redactBasicPii('vou escrever para a loja amanhã.')).toContain('loja');
    expect(redactBasicPii('vai mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vão enviar sobre a vitória do time amanhã.')).toContain('vitória');
    expect(redactBasicPii('vou transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vai responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vou digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('vai compartilhar com a equipe amanhã.')).toContain('equipe');
    expect(redactBasicPii('vai falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('vão mencionar a clara explicação amanhã.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-CONDICIONAL — prenome ambíguo após condicional', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita no condicional', () => {
    const frases = [
      'escreveria para a clara depois.',
      'mandaria mensagem pra rosa depois.',
      'enviariam no whatsapp para a esperança depois.',
      'responderíamos a rosa depois.',
      'retornaria mensagem pra marco depois.',
      'digitaria para a clara depois.',
      'teclariam para a rosa depois.',
      'transmitiria para a clara depois.',
      'avisaria para a clara depois.',
      'publicariam para a rosa depois.',
      'encaminharíamos para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação no condicional', () => {
    const frases = [
      'compartilharia com a rosa depois.',
      'compartilhariam com a clara depois.',
      'chamariam no whatsapp a rosa depois.',
      'digitaria no whatsapp a clara depois.',
      'falaria com a clara depois.',
      'conversaríamos com a rosa depois.',
      'ligaria para a esperança depois.',
      'perguntaria para a clara depois.',
      'perguntaria pela clara depois.',
      'procurariam pelo marco depois.',
      'encontraria a rosa depois.',
      'conheceria a esperança depois.',
      'atenderíamos o marco depois.',
      'ajudaria a clara depois.',
      'chamariam a rosa depois.',
      'falaria da clara depois.',
      'conversaria sobre a clara depois.',
      'comentaria da clara depois.',
      'mencionariam a clara depois.',
      'citaria a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após condicional segue preservado', () => {
    expect(redactBasicPii('escreveria para a loja depois.')).toContain('loja');
    expect(redactBasicPii('mandaria para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('enviariam sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('transmitiria sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('responderia a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('digitaria a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('compartilharia com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('falaria da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('mencionariam a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-PLURAL-1 — prenome ambíguo após 1ª pessoa do plural', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita na 1ª plural', () => {
    const frases = [
      'escrevemos para a clara hoje.',
      'mandamos mensagem pra rosa hoje.',
      'enviamos no whatsapp para a esperança hoje.',
      'respondemos a rosa hoje.',
      'retornamos mensagem pra marco hoje.',
      'digitamos para a clara hoje.',
      'teclamos para a rosa hoje.',
      'transmitimos para a clara hoje.',
      'avisamos para a clara hoje.',
      'publicamos para a rosa hoje.',
      'encaminhamos para a clara hoje.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação na 1ª plural', () => {
    const frases = [
      'compartilhamos com a rosa hoje.',
      'chamamos no whatsapp a rosa hoje.',
      'digitamos no whatsapp a clara hoje.',
      'falamos com a clara hoje.',
      'conversamos com a rosa hoje.',
      'reunimos com a clara hoje.',
      'ligamos para a esperança hoje.',
      'perguntamos para a clara hoje.',
      'perguntamos pela clara hoje.',
      'procuramos pelo marco hoje.',
      'encontramos a rosa hoje.',
      'conhecemos a esperança hoje.',
      'atendemos o marco hoje.',
      'ajudamos a clara hoje.',
      'chamamos a rosa hoje.',
      'falamos da clara hoje.',
      'conversamos sobre a clara hoje.',
      'comentamos da clara hoje.',
      'mencionamos a clara hoje.',
      'citamos a clara hoje.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após 1ª plural segue preservado', () => {
    expect(redactBasicPii('escrevemos para a loja hoje.')).toContain('loja');
    expect(redactBasicPii('mandamos para a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('enviamos sobre a vitória do time hoje.')).toContain('vitória');
    expect(redactBasicPii('transmitimos sobre o marco legal hoje.')).toContain('marco legal');
    expect(redactBasicPii('respondemos a explicação clara hoje.')).toContain('clara');
    expect(redactBasicPii('digitamos a clara explicação hoje.')).toContain('clara explicação');
    expect(redactBasicPii('compartilhamos com a equipe hoje.')).toContain('equipe');
    expect(redactBasicPii('falamos da vitória do time hoje.')).toContain('vitória');
    expect(redactBasicPii('mencionamos a clara explicação hoje.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-AUXILIAR-FUTURO — prenome ambíguo após auxiliar futuro', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita com auxiliar futuro', () => {
    const frases = [
      'irei escrever para a clara amanhã.',
      'irá mandar mensagem pra rosa depois.',
      'irão enviar no whatsapp para a esperança amanhã.',
      'iremos responder a rosa depois.',
      'irei retornar mensagem pra marco amanhã.',
      'irá digitar para a clara depois.',
      'irão teclar para a rosa amanhã.',
      'irei transmitir para a clara depois.',
      'irá avisar para a clara amanhã.',
      'irão publicar para a rosa depois.',
      'iremos encaminhar para a clara amanhã.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com auxiliar futuro', () => {
    const frases = [
      'irei compartilhar com a rosa amanhã.',
      'irá compartilhar com a clara depois.',
      'irão chamar no whatsapp a rosa depois.',
      'irei digitar no whatsapp a clara depois.',
      'irá falar com a clara amanhã.',
      'iremos conversar com a rosa depois.',
      'irá ligar para a esperança depois.',
      'irei perguntar para a clara amanhã.',
      'irá perguntar pela clara depois.',
      'irão procurar pelo marco depois.',
      'irá encontrar a rosa amanhã.',
      'irei conhecer a esperança depois.',
      'iremos atender o marco depois.',
      'irá ajudar a clara amanhã.',
      'irão chamar a rosa depois.',
      'irá falar da clara depois.',
      'irei conversar sobre a clara amanhã.',
      'irá comentar da clara depois.',
      'irão mencionar a clara depois.',
      'irei citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após auxiliar futuro segue preservado', () => {
    expect(redactBasicPii('irei escrever para a loja amanhã.')).toContain('loja');
    expect(redactBasicPii('irá mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão enviar sobre a vitória do time amanhã.')).toContain('vitória');
    expect(redactBasicPii('irei transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('irá responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('irei digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('irá compartilhar com a equipe amanhã.')).toContain('equipe');
    expect(redactBasicPii('irá falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão mencionar a clara explicação amanhã.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO — prenome ambíguo com advérbio entre auxiliar e infinitivo', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita com advérbio intercalado', () => {
    const frases = [
      'vou já escrever para a clara amanhã.',
      'vai logo mandar mensagem pra rosa depois.',
      'irão ainda enviar no whatsapp para a esperança amanhã.',
      'vamos também responder a rosa depois.',
      'irei agora retornar mensagem pra marco amanhã.',
      'irá só digitar para a clara depois.',
      'vão apenas teclar para a rosa amanhã.',
      'vou certamente transmitir para a clara depois.',
      'vai provavelmente avisar para a clara amanhã.',
      'irão hoje publicar para a rosa depois.',
      'iremos amanhã encaminhar para a clara depois.',
      'vou já já escrever para a rosa depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio intercalado', () => {
    const frases = [
      'vou já compartilhar com a rosa amanhã.',
      'irá logo compartilhar com a clara depois.',
      'vão ainda chamar no whatsapp a rosa depois.',
      'irei também digitar no whatsapp a clara depois.',
      'vai já falar com a clara amanhã.',
      'vamos logo conversar com a rosa depois.',
      'irá ainda ligar para a esperança depois.',
      'vou também perguntar para a clara amanhã.',
      'vai certamente perguntar pela clara depois.',
      'irão provavelmente procurar pelo marco depois.',
      'irá já encontrar a rosa amanhã.',
      'irei logo conhecer a esperança depois.',
      'vamos ainda atender o marco depois.',
      'vai também ajudar a clara amanhã.',
      'vão já chamar a rosa depois.',
      'irá logo falar da clara depois.',
      'irei ainda conversar sobre a clara amanhã.',
      'vai também comentar da clara depois.',
      'irão certamente mencionar a clara depois.',
      'vou provavelmente citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio intercalado segue preservado', () => {
    expect(redactBasicPii('vou já escrever para a loja amanhã.')).toContain('loja');
    expect(redactBasicPii('irá logo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vão ainda enviar sobre a vitória do time amanhã.')).toContain('vitória');
    expect(redactBasicPii('irei também transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vai certamente responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vou já digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('irá logo compartilhar com a equipe amanhã.')).toContain('equipe');
    expect(redactBasicPii('vai ainda falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('vão também mencionar a clara explicação amanhã.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-CONDICIONAL-PERIFRASTICO — prenome ambíguo após condicional perifrástico', () => {
  it('redige prenome ambíguo destinatário dos verbos de escrita no condicional perifrástico', () => {
    const frases = [
      'iria escrever para a clara depois.',
      'iria mandar mensagem pra rosa depois.',
      'iriam enviar no whatsapp para a esperança depois.',
      'iríamos responder a rosa depois.',
      'iria retornar mensagem pra marco depois.',
      'iria digitar para a clara depois.',
      'iriam teclar para a rosa depois.',
      'iria transmitir para a clara depois.',
      'iria avisar para a clara depois.',
      'iriam publicar para a rosa depois.',
      'iríamos encaminhar para a clara depois.',
      'iria já escrever para a rosa depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação no condicional perifrástico', () => {
    const frases = [
      'iria compartilhar com a rosa depois.',
      'iria compartilhar com a clara depois.',
      'iriam chamar no whatsapp a rosa depois.',
      'iria digitar no whatsapp a clara depois.',
      'iria falar com a clara depois.',
      'iríamos conversar com a rosa depois.',
      'iria ligar para a esperança depois.',
      'iria perguntar para a clara depois.',
      'iria perguntar pela clara depois.',
      'iriam procurar pelo marco depois.',
      'iria encontrar a rosa depois.',
      'iria conhecer a esperança depois.',
      'iríamos atender o marco depois.',
      'iria ajudar a clara depois.',
      'iriam chamar a rosa depois.',
      'iria falar da clara depois.',
      'iria conversar sobre a clara depois.',
      'iria comentar da clara depois.',
      'iriam mencionar a clara depois.',
      'iria citar a clara depois.',
      'iríamos logo conversar com a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato após condicional perifrástico segue preservado', () => {
    expect(redactBasicPii('iria escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('iria mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('iriam enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('iria responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('iria digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('iria falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iriam mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO — prenome ambíguo com locução adverbial entre auxiliar e infinitivo', () => {
  it('redige prenome ambíguo destinatário com locução adverbial intercalada', () => {
    const frases = [
      'vou de novo escrever para a clara depois.',
      'vai em breve mandar mensagem pra rosa depois.',
      'irão sem dúvida enviar no whatsapp para a esperança depois.',
      'vamos com certeza responder a rosa depois.',
      'irei mais tarde retornar mensagem pra marco depois.',
      'irá de imediato digitar para a clara depois.',
      'vão por enquanto teclar para a rosa depois.',
      'iria às vezes transmitir para a clara depois.',
      'iriam de vez em quando avisar para a clara depois.',
      'iríamos daqui a pouco publicar para a rosa depois.',
      'vou o quanto antes encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução adverbial', () => {
    const frases = [
      'vou em seguida compartilhar com a rosa depois.',
      'vai de repente chamar no whatsapp a rosa depois.',
      'iria por acaso digitar no whatsapp a clara depois.',
      'vou sem falta falar com a clara depois.',
      'vamos com urgência conversar com a rosa depois.',
      'irá de pressa ligar para a esperança depois.',
      'vai pela manhã perguntar para a clara depois.',
      'iria pela tarde perguntar pela clara depois.',
      'irão à noite procurar pelo marco depois.',
      'vai logo mais encontrar a rosa depois.',
      'vou de novo conhecer a esperança depois.',
      'vamos em breve atender o marco depois.',
      'irá sem dúvida ajudar a clara depois.',
      'vão com certeza chamar a rosa depois.',
      'iria mais tarde falar da clara depois.',
      'vou de imediato conversar sobre a clara depois.',
      'vai por enquanto comentar da clara depois.',
      'irão às vezes mencionar a clara depois.',
      'iria de vez em quando citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução adverbial segue preservado', () => {
    expect(redactBasicPii('vou de novo escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai em breve mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão sem dúvida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com certeza transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou mais tarde responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de imediato digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria por enquanto compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou às vezes falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão de vez em quando mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-2 — prenome ambíguo com locução fora da lista anterior', () => {
  it('redige prenome ambíguo destinatário com locução adverbial intercalada', () => {
    const frases = [
      'vou a qualquer momento escrever para a clara depois.',
      'vai a todo momento mandar mensagem pra rosa depois.',
      'irão a qualquer hora enviar no whatsapp para a esperança depois.',
      'vamos em algum momento responder a rosa depois.',
      'irei em outro momento retornar mensagem pra marco depois.',
      'irá em pouco tempo digitar para a clara depois.',
      'vão dentro em pouco teclar para a rosa depois.',
      'iria em instantes transmitir para a clara depois.',
      'iriam por ora avisar para a clara depois.',
      'iríamos por agora publicar para a rosa depois.',
      'vou neste momento encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução fora da lista', () => {
    const frases = [
      'vou nesse momento compartilhar com a rosa depois.',
      'vai ao mesmo tempo chamar no whatsapp a rosa depois.',
      'iria de tempos em tempos digitar no whatsapp a clara depois.',
      'vou de quando em quando falar com a clara depois.',
      'vamos de hora em hora conversar com a rosa depois.',
      'irá a qualquer instante ligar para a esperança depois.',
      'vai de qualquer forma perguntar para a clara depois.',
      'iria de qualquer jeito perguntar pela clara depois.',
      'irão por via das dúvidas procurar pelo marco depois.',
      'vai antes de mais nada encontrar a rosa depois.',
      'vou de uma vez conhecer a esperança depois.',
      'vamos a qualquer momento atender o marco depois.',
      'irá a todo momento ajudar a clara depois.',
      'vão a qualquer hora chamar a rosa depois.',
      'iria em algum momento falar da clara depois.',
      'vou em outro momento conversar sobre a clara depois.',
      'vai em pouco tempo comentar da clara depois.',
      'irão dentro em pouco mencionar a clara depois.',
      'iria em instantes citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução fora da lista segue preservado', () => {
    expect(redactBasicPii('vou a qualquer momento escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai a todo momento mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão a qualquer hora enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria em algum momento transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou em outro momento responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai em pouco tempo digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria dentro em pouco compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou de tempos em tempos falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão de quando em quando mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-2 — prenome ambíguo com advérbio fora da lista curta', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado fora da lista', () => {
    const frases = [
      'vou antes escrever para a clara depois.',
      'vai tarde mandar mensagem pra rosa depois.',
      'irão direto enviar no whatsapp para a esperança depois.',
      'vamos depressa responder a rosa depois.',
      'irei devagar retornar mensagem pra marco depois.',
      'irá somente digitar para a clara depois.',
      'vão inclusive teclar para a rosa depois.',
      'iria sobretudo transmitir para a clara depois.',
      'iriam quase avisar para a clara depois.',
      'iríamos bem publicar para a rosa depois.',
      'vou muito encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio fora da lista', () => {
    const frases = [
      'vou aqui compartilhar com a rosa depois.',
      'vai ali chamar no whatsapp a rosa depois.',
      'iria lá digitar no whatsapp a clara depois.',
      'vou aí falar com a clara depois.',
      'vamos cá conversar com a rosa depois.',
      'irá perto ligar para a esperança depois.',
      'vai longe perguntar para a clara depois.',
      'iria dentro perguntar pela clara depois.',
      'irão fora procurar pelo marco depois.',
      'vai adiante encontrar a rosa depois.',
      'vou atrás conhecer a esperança depois.',
      'vamos assim atender o marco depois.',
      'irá então ajudar a clara depois.',
      'vão enfim chamar a rosa depois.',
      'iria pouco falar da clara depois.',
      'vou bastante conversar sobre a clara depois.',
      'vai demais comentar da clara depois.',
      'irão ontem mencionar a clara depois.',
      'iria anteontem citar a clara depois.',
      'vou quiçá falar com a clara depois.',
      'vai porventura conversar com a rosa depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio fora da lista segue preservado', () => {
    expect(redactBasicPii('vou antes escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai tarde mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão direto enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria sobretudo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou muito responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai somente digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria aqui compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou enfim falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão ontem mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-3 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução adverbial intercalada', () => {
    const frases = [
      'vou desde já escrever para a clara depois.',
      'vai a partir de agora mandar mensagem pra rosa depois.',
      'irão daqui em diante enviar no whatsapp para a esperança depois.',
      'vamos de agora em diante responder a rosa depois.',
      'irei de hoje em diante retornar mensagem pra marco depois.',
      'irá em primeiro lugar digitar para a clara depois.',
      'vão em segundo lugar teclar para a rosa depois.',
      'iria por fim transmitir para a clara depois.',
      'iriam ao final avisar para a clara depois.',
      'iríamos no final publicar para a rosa depois.',
      'vou a seguir encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de propósito compartilhar com a rosa depois.',
      'vai sem querer chamar no whatsapp a rosa depois.',
      'iria por engano digitar no whatsapp a clara depois.',
      'vou em silêncio falar com a clara depois.',
      'vamos em voz alta conversar com a rosa depois.',
      'irá em voz baixa ligar para a esperança depois.',
      'vai de bom grado perguntar para a clara depois.',
      'iria a contragosto perguntar pela clara depois.',
      'irão em geral procurar pelo marco depois.',
      'vai em particular encontrar a rosa depois.',
      'vou em especial conhecer a esperança depois.',
      'vamos de qualquer maneira atender o marco depois.',
      'irá de qualquer modo ajudar a clara depois.',
      'vão em todo caso chamar a rosa depois.',
      'iria de todo modo falar da clara depois.',
      'vou a seguir conversar sobre a clara depois.',
      'vai por fim comentar da clara depois.',
      'irão ao final mencionar a clara depois.',
      'iria no final citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou desde já escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai a partir de agora mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão daqui em diante enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de propósito transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou em silêncio responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai em voz alta digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria em geral compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou de qualquer maneira falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão por fim mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-3 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou jamais escrever para a clara depois.',
      'vai acaso mandar mensagem pra rosa depois.',
      'irão tampouco enviar no whatsapp para a esperança depois.',
      'vamos sequer responder a rosa depois.',
      'irei aliás retornar mensagem pra marco depois.',
      'irá ademais digitar para a clara depois.',
      'vão outrossim teclar para a rosa depois.',
      'iria afinal transmitir para a clara depois.',
      'iriam outrora avisar para a clara depois.',
      'iríamos melhor publicar para a rosa depois.',
      'vou mais encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou menos compartilhar com a rosa depois.',
      'vai mal chamar no whatsapp a rosa depois.',
      'iria pior digitar no whatsapp a clara depois.',
      'vou tanto falar com a clara depois.',
      'vamos quanto conversar com a rosa depois.',
      'irá oxalá ligar para a esperança depois.',
      'vai todavia perguntar para a clara depois.',
      'iria contudo perguntar pela clara depois.',
      'irão entretanto procurar pelo marco depois.',
      'vai porém encontrar a rosa depois.',
      'vou portanto conhecer a esperança depois.',
      'vamos pois atender o marco depois.',
      'irá mormente ajudar a clara depois.',
      'vão acolá chamar a rosa depois.',
      'iria além falar da clara depois.',
      'vou aquém conversar sobre a clara depois.',
      'vai acima comentar da clara depois.',
      'irão abaixo mencionar a clara depois.',
      'iria diante citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou jamais escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai acaso mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão tampouco enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria aliás transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou mais responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai ademais digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria menos compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou afinal falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão todavia mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-4 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de antemão escrever para a clara depois.',
      'vai com antecedência mandar mensagem pra rosa depois.',
      'irão em cima da hora enviar no whatsapp para a esperança depois.',
      'vamos de última hora responder a rosa depois.',
      'irei sem demora retornar mensagem pra marco depois.',
      'irá de pronto digitar para a clara depois.',
      'vão a tempo teclar para a rosa depois.',
      'iria de manhã transmitir para a clara depois.',
      'iriam de tarde avisar para a clara depois.',
      'iríamos de noite publicar para a rosa depois.',
      'vou de madrugada encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou ao amanhecer compartilhar com a rosa depois.',
      'vai ao entardecer chamar no whatsapp a rosa depois.',
      'iria ao anoitecer digitar no whatsapp a clara depois.',
      'vou aos poucos falar com a clara depois.',
      'vamos pouco a pouco conversar com a rosa depois.',
      'irá passo a passo ligar para a esperança depois.',
      'vai outra vez perguntar para a clara depois.',
      'iria mais uma vez perguntar pela clara depois.',
      'irão de uma só vez procurar pelo marco depois.',
      'vai de vez encontrar a rosa depois.',
      'vou a sério conhecer a esperança depois.',
      'vamos de verdade atender o marco depois.',
      'irá para valer ajudar a clara depois.',
      'vão por descuido chamar a rosa depois.',
      'iria por distração falar da clara depois.',
      'vou de antemão conversar sobre a clara depois.',
      'vai sem demora comentar da clara depois.',
      'irão de manhã mencionar a clara depois.',
      'iria de noite citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de antemão escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com antecedência mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão em cima da hora enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de manhã transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou sem demora responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de pronto digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria ao amanhecer compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou aos poucos falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão de noite mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-4 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou deveras escrever para a clara depois.',
      'vai assaz mandar mensagem pra rosa depois.',
      'irão mui enviar no whatsapp para a esperança depois.',
      'vamos sobremaneira responder a rosa depois.',
      'irei sobremodo retornar mensagem pra marco depois.',
      'irá debalde digitar para a clara depois.',
      'vão decerto teclar para a rosa depois.',
      'iria não transmitir para a clara depois.',
      'iriam nem avisar para a clara depois.',
      'iríamos muitíssimo publicar para a rosa depois.',
      'vou pouquíssimo encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou cedíssimo compartilhar com a rosa depois.',
      'vai tardíssimo chamar no whatsapp a rosa depois.',
      'iria deveras digitar no whatsapp a clara depois.',
      'vou assaz falar com a clara depois.',
      'vamos mui conversar com a rosa depois.',
      'irá sobremaneira ligar para a esperança depois.',
      'vai sobremodo perguntar para a clara depois.',
      'iria debalde perguntar pela clara depois.',
      'irão decerto procurar pelo marco depois.',
      'vai não encontrar a rosa depois.',
      'vou nem conhecer a esperança depois.',
      'vamos muitíssimo atender o marco depois.',
      'irá pouquíssimo ajudar a clara depois.',
      'vão cedíssimo chamar a rosa depois.',
      'iria tardíssimo falar da clara depois.',
      'vou deveras conversar sobre a clara depois.',
      'vai assaz comentar da clara depois.',
      'irão mui mencionar a clara depois.',
      'iria sobremaneira citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou deveras escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai assaz mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão mui enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria sobremaneira transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou sobremodo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai debalde digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria decerto compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou não falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão nem mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-5 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou a todo custo escrever para a clara depois.',
      'vai por completo mandar mensagem pra rosa depois.',
      'irão por inteiro enviar no whatsapp para a esperança depois.',
      'vamos em definitivo responder a rosa depois.',
      'irei a longo prazo retornar mensagem pra marco depois.',
      'irá a curto prazo digitar para a clara depois.',
      'vão a médio prazo teclar para a rosa depois.',
      'iria em contrapartida transmitir para a clara depois.',
      'iriam em compensação avisar para a clara depois.',
      'iríamos ao contrário publicar para a rosa depois.',
      'vou a princípio encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou em princípio compartilhar com a rosa depois.',
      'vai a rigor chamar no whatsapp a rosa depois.',
      'iria em tese digitar no whatsapp a clara depois.',
      'vou na prática falar com a clara depois.',
      'vamos no fundo conversar com a rosa depois.',
      'irá por sorte ligar para a esperança depois.',
      'vai por azar perguntar para a clara depois.',
      'iria por pouco perguntar pela clara depois.',
      'irão em excesso procurar pelo marco depois.',
      'vai em demasia encontrar a rosa depois.',
      'vou à vontade conhecer a esperança depois.',
      'vamos a pedido atender o marco depois.',
      'irá no dia seguinte ajudar a clara depois.',
      'vão ao cair da noite chamar a rosa depois.',
      'iria de toda sorte falar da clara depois.',
      'vou a todo custo conversar sobre a clara depois.',
      'vai por completo comentar da clara depois.',
      'irão em definitivo mencionar a clara depois.',
      'iria a longo prazo citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou a todo custo escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai por completo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão por inteiro enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria em definitivo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou a longo prazo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai a curto prazo digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria em princípio compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou na prática falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão no fundo mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-5 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou destarte escrever para a clara depois.',
      'vai dessarte mandar mensagem pra rosa depois.',
      'irão antanho enviar no whatsapp para a esperança depois.',
      'vamos agorinha responder a rosa depois.',
      'irei cedinho retornar mensagem pra marco depois.',
      'irá devagarinho digitar para a clara depois.',
      'vão rapidinho teclar para a rosa depois.',
      'iria pertinho transmitir para a clara depois.',
      'iriam rapidíssimo avisar para a clara depois.',
      'iríamos pertíssimo publicar para a rosa depois.',
      'vou longíssimo encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou destarte compartilhar com a rosa depois.',
      'vai dessarte chamar no whatsapp a rosa depois.',
      'iria antanho digitar no whatsapp a clara depois.',
      'vou agorinha falar com a clara depois.',
      'vamos cedinho conversar com a rosa depois.',
      'irá devagarinho ligar para a esperança depois.',
      'vai rapidinho perguntar para a clara depois.',
      'iria pertinho perguntar pela clara depois.',
      'irão rapidíssimo procurar pelo marco depois.',
      'vai pertíssimo encontrar a rosa depois.',
      'vou longíssimo conhecer a esperança depois.',
      'vamos destarte atender o marco depois.',
      'irá dessarte ajudar a clara depois.',
      'vão antanho chamar a rosa depois.',
      'iria agorinha falar da clara depois.',
      'vou cedinho conversar sobre a clara depois.',
      'vai devagarinho comentar da clara depois.',
      'irão rapidinho mencionar a clara depois.',
      'iria pertinho citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou destarte escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai dessarte mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão antanho enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria agorinha transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou cedinho responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai devagarinho digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria rapidinho compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou pertinho falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão rapidíssimo mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-6 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou a toda hora escrever para a clara depois.',
      'vai a todo instante mandar mensagem pra rosa depois.',
      'irão a qualquer custo enviar no whatsapp para a esperança depois.',
      'vamos a qualquer preço responder a rosa depois.',
      'irei a qualquer tempo retornar mensagem pra marco depois.',
      'irá em qualquer caso digitar para a clara depois.',
      'vão em hipótese alguma teclar para a rosa depois.',
      'iria de forma alguma transmitir para a clara depois.',
      'iriam de jeito nenhum avisar para a clara depois.',
      'iríamos na hora certa publicar para a rosa depois.',
      'vou no momento certo encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou em tempo hábil compartilhar com a rosa depois.',
      'vai a todo vapor chamar no whatsapp a rosa depois.',
      'iria a toda velocidade digitar no whatsapp a clara depois.',
      'vou fora de hora falar com a clara depois.',
      'vamos a seu tempo conversar com a rosa depois.',
      'irá no devido tempo ligar para a esperança depois.',
      'vai ao longo do tempo perguntar para a clara depois.',
      'iria dia após dia perguntar pela clara depois.',
      'irão dia a dia procurar pelo marco depois.',
      'vai hora após hora encontrar a rosa depois.',
      'vou de dia em dia conhecer a esperança depois.',
      'vamos de mês em mês atender o marco depois.',
      'irá vez por outra ajudar a clara depois.',
      'vão uma vez ou outra chamar a rosa depois.',
      'iria muitas vezes falar da clara depois.',
      'vou a toda hora conversar sobre a clara depois.',
      'vai a todo instante comentar da clara depois.',
      'irão a qualquer custo mencionar a clara depois.',
      'iria a qualquer preço citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou a toda hora escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai a todo instante mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão a qualquer custo enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria a qualquer preço transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou a qualquer tempo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai em qualquer caso digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria em tempo hábil compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou fora de hora falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão ao longo do tempo mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-6 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou junto escrever para a clara depois.',
      'vai online mandar mensagem pra rosa depois.',
      'irão breve enviar no whatsapp para a esperança depois.',
      'vamos súbito responder a rosa depois.',
      'irei embora retornar mensagem pra marco depois.',
      'irá afora digitar para a clara depois.',
      'vão rápido teclar para a rosa depois.',
      'iria manso transmitir para a clara depois.',
      'iriam quieto avisar para a clara depois.',
      'iríamos sozinho publicar para a rosa depois.',
      'vou presencial encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou junto compartilhar com a rosa depois.',
      'vai online chamar no whatsapp a rosa depois.',
      'iria breve digitar no whatsapp a clara depois.',
      'vou súbito falar com a clara depois.',
      'vamos embora conversar com a rosa depois.',
      'irá afora ligar para a esperança depois.',
      'vai rápido perguntar para a clara depois.',
      'iria manso perguntar pela clara depois.',
      'irão quieto procurar pelo marco depois.',
      'vai sozinho encontrar a rosa depois.',
      'vou presencial conhecer a esperança depois.',
      'vamos junto atender o marco depois.',
      'irá online ajudar a clara depois.',
      'vão breve chamar a rosa depois.',
      'iria súbito falar da clara depois.',
      'vou embora conversar sobre a clara depois.',
      'vai afora comentar da clara depois.',
      'irão rápido mencionar a clara depois.',
      'iria manso citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou junto escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai online mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão breve enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria súbito transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou embora responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai afora digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria rápido compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou manso falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão quieto mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-7 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou em tempo real escrever para a clara depois.',
      'vai a qualquer minuto mandar mensagem pra rosa depois.',
      'irão de hora marcada enviar no whatsapp para a esperança depois.',
      'vamos em cima do lance responder a rosa depois.',
      'irei de última hora retornar mensagem pra marco depois.',
      'irá a todo tempo digitar para a clara depois.',
      'vão o tempo todo teclar para a rosa depois.',
      'iria em qualquer momento transmitir para a clara depois.',
      'iriam de instante em instante avisar para a clara depois.',
      'iríamos de minuto em minuto publicar para a rosa depois.',
      'vou de segundo em segundo encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou em questão de minutos compartilhar com a rosa depois.',
      'vai em questão de segundos chamar no whatsapp a rosa depois.',
      'iria num piscar de olhos digitar no whatsapp a clara depois.',
      'vou de súbito falar com a clara depois.',
      'vamos de chofre conversar com a rosa depois.',
      'irá de improviso ligar para a esperança depois.',
      'vai de surpresa perguntar para a clara depois.',
      'iria sem aviso perguntar pela clara depois.',
      'irão de caso pensado procurar pelo marco depois.',
      'vai lado a lado encontrar a rosa depois.',
      'vou cara a cara conhecer a esperança depois.',
      'vamos frente a frente atender o marco depois.',
      'irá em conjunto ajudar a clara depois.',
      'vão em parceria chamar a rosa depois.',
      'iria de perto falar da clara depois.',
      'vou em tempo real conversar sobre a clara depois.',
      'vai a qualquer minuto comentar da clara depois.',
      'irão de hora marcada mencionar a clara depois.',
      'iria em cima do lance citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou em tempo real escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai a qualquer minuto mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de hora marcada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria em cima do lance transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou de última hora responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai a todo tempo digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria em questão de minutos compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou de súbito falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão de caso pensado mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-7 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou remoto escrever para a clara depois.',
      'vai virtual mandar mensagem pra rosa depois.',
      'irão digital enviar no whatsapp para a esperança depois.',
      'vamos híbrido responder a rosa depois.',
      'irei síncrono retornar mensagem pra marco depois.',
      'irá assíncrono digitar para a clara depois.',
      'vão lento teclar para a rosa depois.',
      'iria calmo transmitir para a clara depois.',
      'iriam tranquilo avisar para a clara depois.',
      'iríamos atento publicar para a rosa depois.',
      'vou discreto encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou remoto compartilhar com a rosa depois.',
      'vai virtual chamar no whatsapp a rosa depois.',
      'iria digital digitar no whatsapp a clara depois.',
      'vou híbrido falar com a clara depois.',
      'vamos síncrono conversar com a rosa depois.',
      'irá assíncrono ligar para a esperança depois.',
      'vai lento perguntar para a clara depois.',
      'iria calmo perguntar pela clara depois.',
      'irão tranquilo procurar pelo marco depois.',
      'vai atento encontrar a rosa depois.',
      'vou discreto conhecer a esperança depois.',
      'vamos remoto atender o marco depois.',
      'irá virtual ajudar a clara depois.',
      'vão digital chamar a rosa depois.',
      'iria híbrido falar da clara depois.',
      'vou síncrono conversar sobre a clara depois.',
      'vai assíncrono comentar da clara depois.',
      'irão lento mencionar a clara depois.',
      'iria calmo citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou remoto escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai virtual mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão digital enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria híbrido transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou síncrono responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai assíncrono digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria lento compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou calmo falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão tranquilo mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-8 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou em boa hora escrever para a clara depois.',
      'vai na hora exata mandar mensagem pra rosa depois.',
      'irão no momento exato enviar no whatsapp para a esperança depois.',
      'vamos em momento oportuno responder a rosa depois.',
      'irei custe o que custar retornar mensagem pra marco depois.',
      'irá por bem ou por mal digitar para a clara depois.',
      'vão de uma forma ou de outra teclar para a rosa depois.',
      'iria querendo ou não transmitir para a clara depois.',
      'iriam gostando ou não avisar para a clara depois.',
      'iríamos de bom humor publicar para a rosa depois.',
      'vou de mau humor encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou em alto e bom som compartilhar com a rosa depois.',
      'vai a plenos pulmões chamar no whatsapp a rosa depois.',
      'iria de peito aberto digitar no whatsapp a clara depois.',
      'vou de coração aberto falar com a clara depois.',
      'vamos com toda a calma conversar com a rosa depois.',
      'irá com calma ligar para a esperança depois.',
      'vai com paciência perguntar para a clara depois.',
      'iria com cuidado perguntar pela clara depois.',
      'irão em boa hora procurar pelo marco depois.',
      'vai na hora exata encontrar a rosa depois.',
      'vou no momento exato conhecer a esperança depois.',
      'vamos em momento oportuno atender o marco depois.',
      'irá custe o que custar ajudar a clara depois.',
      'vão por bem ou por mal chamar a rosa depois.',
      'iria de uma forma ou de outra falar da clara depois.',
      'vou querendo ou não conversar sobre a clara depois.',
      'vai gostando ou não comentar da clara depois.',
      'irão de bom humor mencionar a clara depois.',
      'iria de mau humor citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou em boa hora escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai na hora exata mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão no momento exato enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria em momento oportuno transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou custe o que custar responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai por bem ou por mal digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria de uma forma ou de outra compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou querendo ou não falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão gostando ou não mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-8 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou sereno escrever para a clara depois.',
      'vai alegre mandar mensagem pra rosa depois.',
      'irão focado enviar no whatsapp para a esperança depois.',
      'vamos concentrado responder a rosa depois.',
      'irei motivado retornar mensagem pra marco depois.',
      'irá animado digitar para a clara depois.',
      'vão confiante teclar para a rosa depois.',
      'iria seguro transmitir para a clara depois.',
      'iriam firme avisar para a clara depois.',
      'iríamos gentil publicar para a rosa depois.',
      'vou cordial encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou sereno compartilhar com a rosa depois.',
      'vai alegre chamar no whatsapp a rosa depois.',
      'iria focado digitar no whatsapp a clara depois.',
      'vou concentrado falar com a clara depois.',
      'vamos motivado conversar com a rosa depois.',
      'irá animado ligar para a esperança depois.',
      'vai confiante perguntar para a clara depois.',
      'iria seguro perguntar pela clara depois.',
      'irão firme procurar pelo marco depois.',
      'vai gentil encontrar a rosa depois.',
      'vou cordial conhecer a esperança depois.',
      'vamos sereno atender o marco depois.',
      'irá alegre ajudar a clara depois.',
      'vão focado chamar a rosa depois.',
      'iria concentrado falar da clara depois.',
      'vou motivado conversar sobre a clara depois.',
      'vai animado comentar da clara depois.',
      'irão confiante mencionar a clara depois.',
      'iria seguro citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou sereno escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai alegre mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão focado enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria concentrado transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou motivado responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai animado digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria confiante compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou seguro falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão firme mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-9 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de mãos dadas escrever para a clara depois.',
      'vai de braços abertos mandar mensagem pra rosa depois.',
      'irão de cabeça erguida enviar no whatsapp para a esperança depois.',
      'vamos de olhos fechados responder a rosa depois.',
      'irei com todo o respeito retornar mensagem pra marco depois.',
      'irá com toda a certeza digitar para a clara depois.',
      'vão com todo o carinho teclar para a rosa depois.',
      'iria com todo o cuidado transmitir para a clara depois.',
      'iriam a passos largos avisar para a clara depois.',
      'iríamos em ritmo acelerado publicar para a rosa depois.',
      'vou sem sombra de dúvida encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou sem medo de errar compartilhar com a rosa depois.',
      'vai por via de regra chamar no whatsapp a rosa depois.',
      'iria em linhas gerais digitar no whatsapp a clara depois.',
      'vou de um modo geral falar com a clara depois.',
      'vamos a bem da verdade conversar com a rosa depois.',
      'irá em última análise ligar para a esperança depois.',
      'vai ao pé da letra perguntar para a clara depois.',
      'iria com os pés no chão perguntar pela clara depois.',
      'irão de mãos dadas procurar pelo marco depois.',
      'vai de braços abertos encontrar a rosa depois.',
      'vou de cabeça erguida conhecer a esperança depois.',
      'vamos de olhos fechados atender o marco depois.',
      'irá com todo o respeito ajudar a clara depois.',
      'vão com toda a certeza chamar a rosa depois.',
      'iria com todo o carinho falar da clara depois.',
      'vou com todo o cuidado conversar sobre a clara depois.',
      'vai a passos largos comentar da clara depois.',
      'irão em ritmo acelerado mencionar a clara depois.',
      'iria sem sombra de dúvida citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de mãos dadas escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de braços abertos mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de cabeça erguida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de olhos fechados transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com todo o respeito responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a certeza digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria com todo o carinho compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou com todo o cuidado falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão a passos largos mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-9 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou disposto escrever para a clara depois.',
      'vai decidido mandar mensagem pra rosa depois.',
      'irão empenhado enviar no whatsapp para a esperança depois.',
      'vamos dedicado responder a rosa depois.',
      'irei comprometido retornar mensagem pra marco depois.',
      'irá entusiasmado digitar para a clara depois.',
      'vão preparado teclar para a rosa depois.',
      'iria interessado transmitir para a clara depois.',
      'iriam empolgado avisar para a clara depois.',
      'iríamos orgulhoso publicar para a rosa depois.',
      'vou agradecido encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou disposto compartilhar com a rosa depois.',
      'vai decidido chamar no whatsapp a rosa depois.',
      'iria empenhado digitar no whatsapp a clara depois.',
      'vou dedicado falar com a clara depois.',
      'vamos comprometido conversar com a rosa depois.',
      'irá entusiasmado ligar para a esperança depois.',
      'vai preparado perguntar para a clara depois.',
      'iria interessado perguntar pela clara depois.',
      'irão empolgado procurar pelo marco depois.',
      'vai orgulhoso encontrar a rosa depois.',
      'vou agradecido conhecer a esperança depois.',
      'vamos disposto atender o marco depois.',
      'irá decidido ajudar a clara depois.',
      'vão empenhado chamar a rosa depois.',
      'iria dedicado falar da clara depois.',
      'vou comprometido conversar sobre a clara depois.',
      'vai entusiasmado comentar da clara depois.',
      'irão preparado mencionar a clara depois.',
      'iria interessado citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou disposto escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai decidido mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão empenhado enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria dedicado transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou comprometido responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai entusiasmado digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria preparado compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou interessado falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão empolgado mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-10 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de portas abertas escrever para a clara depois.',
      'vai de coração leve mandar mensagem pra rosa depois.',
      'irão de alma leve enviar no whatsapp para a esperança depois.',
      'vamos com a cabeça fria responder a rosa depois.',
      'irei com o coração tranquilo retornar mensagem pra marco depois.',
      'irá sem pressa nenhuma digitar para a clara depois.',
      'vão sem nenhuma pressa teclar para a rosa depois.',
      'iria sob hipótese alguma transmitir para a clara depois.',
      'iriam de maneira alguma avisar para a clara depois.',
      'iríamos com toda a atenção publicar para a rosa depois.',
      'vou com muita atenção encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com bastante cuidado compartilhar com a rosa depois.',
      'vai com todo o empenho chamar no whatsapp a rosa depois.',
      'iria com grande empenho digitar no whatsapp a clara depois.',
      'vou de forma tranquila falar com a clara depois.',
      'vamos de maneira tranquila conversar com a rosa depois.',
      'irá de forma calma ligar para a esperança depois.',
      'vai com espírito leve perguntar para a clara depois.',
      'iria de peito leve perguntar pela clara depois.',
      'irão de portas abertas procurar pelo marco depois.',
      'vai de coração leve encontrar a rosa depois.',
      'vou de alma leve conhecer a esperança depois.',
      'vamos com a cabeça fria atender o marco depois.',
      'irá com o coração tranquilo ajudar a clara depois.',
      'vão sem pressa nenhuma chamar a rosa depois.',
      'iria sem nenhuma pressa falar da clara depois.',
      'vou sob hipótese alguma conversar sobre a clara depois.',
      'vai de maneira alguma comentar da clara depois.',
      'irão com toda a atenção mencionar a clara depois.',
      'iria com muita atenção citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de portas abertas escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de coração leve mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de alma leve enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com a cabeça fria transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com o coração tranquilo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai sem pressa nenhuma digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria sem nenhuma pressa compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou sob hipótese alguma falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão de maneira alguma mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-10 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou pontual escrever para a clara depois.',
      'vai assíduo mandar mensagem pra rosa depois.',
      'irão aplicado enviar no whatsapp para a esperança depois.',
      'vamos esforçado responder a rosa depois.',
      'irei caprichoso retornar mensagem pra marco depois.',
      'irá zeloso digitar para a clara depois.',
      'vão cuidadoso teclar para a rosa depois.',
      'iria atencioso transmitir para a clara depois.',
      'iriam prestativo avisar para a clara depois.',
      'iríamos solícito publicar para a rosa depois.',
      'vou diligente encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou pontual compartilhar com a rosa depois.',
      'vai assíduo chamar no whatsapp a rosa depois.',
      'iria aplicado digitar no whatsapp a clara depois.',
      'vou esforçado falar com a clara depois.',
      'vamos caprichoso conversar com a rosa depois.',
      'irá zeloso ligar para a esperança depois.',
      'vai cuidadoso perguntar para a clara depois.',
      'iria atencioso perguntar pela clara depois.',
      'irão prestativo procurar pelo marco depois.',
      'vai solícito encontrar a rosa depois.',
      'vou diligente conhecer a esperança depois.',
      'vamos pontual atender o marco depois.',
      'irá assíduo ajudar a clara depois.',
      'vão aplicado chamar a rosa depois.',
      'iria esforçado falar da clara depois.',
      'vou caprichoso conversar sobre a clara depois.',
      'vai zeloso comentar da clara depois.',
      'irão cuidadoso mencionar a clara depois.',
      'iria atencioso citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou pontual escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai assíduo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão aplicado enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria esforçado transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou caprichoso responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai zeloso digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria cuidadoso compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou atencioso falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão prestativo mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-11 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de braços cruzados escrever para a clara depois.',
      'vai de olhos bem abertos mandar mensagem pra rosa depois.',
      'irão de ouvidos bem abertos enviar no whatsapp para a esperança depois.',
      'vamos com a mente aberta responder a rosa depois.',
      'irei com a mente tranquila retornar mensagem pra marco depois.',
      'irá com o espírito tranquilo digitar para a clara depois.',
      'vão sem pressa alguma teclar para a rosa depois.',
      'iria sem nenhuma dúvida transmitir para a clara depois.',
      'iriam com toda a paciência avisar para a clara depois.',
      'iríamos com muita paciência publicar para a rosa depois.',
      'vou com bastante atenção encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com todo o zelo compartilhar com a rosa depois.',
      'vai com grande zelo chamar no whatsapp a rosa depois.',
      'iria de forma serena digitar no whatsapp a clara depois.',
      'vou de maneira serena falar com a clara depois.',
      'vamos de forma leve conversar com a rosa depois.',
      'irá de peito tranquilo ligar para a esperança depois.',
      'vai com a alma leve perguntar para a clara depois.',
      'iria de coração tranquilo perguntar pela clara depois.',
      'irão de braços cruzados procurar pelo marco depois.',
      'vai de olhos bem abertos encontrar a rosa depois.',
      'vou de ouvidos bem abertos conhecer a esperança depois.',
      'vamos com a mente aberta atender o marco depois.',
      'irá com a mente tranquila ajudar a clara depois.',
      'vão com o espírito tranquilo chamar a rosa depois.',
      'iria sem pressa alguma falar da clara depois.',
      'vou sem nenhuma dúvida conversar sobre a clara depois.',
      'vai com toda a paciência comentar da clara depois.',
      'irão com muita paciência mencionar a clara depois.',
      'iria com bastante atenção citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de braços cruzados escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de olhos bem abertos mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de ouvidos bem abertos enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com a mente aberta transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com a mente tranquila responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com o espírito tranquilo digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria sem pressa alguma compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou sem nenhuma dúvida falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão com toda a paciência mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-11 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou metódico escrever para a clara depois.',
      'vai organizado mandar mensagem pra rosa depois.',
      'irão proativo enviar no whatsapp para a esperança depois.',
      'vamos colaborativo responder a rosa depois.',
      'irei participativo retornar mensagem pra marco depois.',
      'irá receptivo digitar para a clara depois.',
      'vão acolhedor teclar para a rosa depois.',
      'iria respeitoso transmitir para a clara depois.',
      'iriam educado avisar para a clara depois.',
      'iríamos prestável publicar para a rosa depois.',
      'vou comunicativo encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou metódico compartilhar com a rosa depois.',
      'vai organizado chamar no whatsapp a rosa depois.',
      'iria proativo digitar no whatsapp a clara depois.',
      'vou colaborativo falar com a clara depois.',
      'vamos participativo conversar com a rosa depois.',
      'irá receptivo ligar para a esperança depois.',
      'vai acolhedor perguntar para a clara depois.',
      'iria respeitoso perguntar pela clara depois.',
      'irão educado procurar pelo marco depois.',
      'vai prestável encontrar a rosa depois.',
      'vou comunicativo conhecer a esperança depois.',
      'vamos metódico atender o marco depois.',
      'irá organizado ajudar a clara depois.',
      'vão proativo chamar a rosa depois.',
      'iria colaborativo falar da clara depois.',
      'vou participativo conversar sobre a clara depois.',
      'vai receptivo comentar da clara depois.',
      'irão acolhedor mencionar a clara depois.',
      'iria respeitoso citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou metódico escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai organizado mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão proativo enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria colaborativo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou participativo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai receptivo digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria acolhedor compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou respeitoso falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão educado mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-12 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de olhos atentos escrever para a clara depois.',
      'vai de ouvidos atentos mandar mensagem pra rosa depois.',
      'irão com a mente serena enviar no whatsapp para a esperança depois.',
      'vamos com o espírito sereno responder a rosa depois.',
      'irei sem qualquer pressa retornar mensagem pra marco depois.',
      'irá sem qualquer dúvida digitar para a clara depois.',
      'vão com toda a dedicação teclar para a rosa depois.',
      'iria com muita dedicação transmitir para a clara depois.',
      'iriam com bastante zelo avisar para a clara depois.',
      'iríamos com grande dedicação publicar para a rosa depois.',
      'vou de forma paciente encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira paciente compartilhar com a rosa depois.',
      'vai de forma atenta chamar no whatsapp a rosa depois.',
      'iria de peito sereno digitar no whatsapp a clara depois.',
      'vou com a alma tranquila falar com a clara depois.',
      'vamos de coração sereno conversar com a rosa depois.',
      'irá de sorriso aberto ligar para a esperança depois.',
      'vai com o coração leve perguntar para a clara depois.',
      'iria de alma tranquila perguntar pela clara depois.',
      'irão de olhos atentos procurar pelo marco depois.',
      'vai de ouvidos atentos encontrar a rosa depois.',
      'vou com a mente serena conhecer a esperança depois.',
      'vamos com o espírito sereno atender o marco depois.',
      'irá sem qualquer pressa ajudar a clara depois.',
      'vão sem qualquer dúvida chamar a rosa depois.',
      'iria com toda a dedicação falar da clara depois.',
      'vou com muita dedicação conversar sobre a clara depois.',
      'vai com bastante zelo comentar da clara depois.',
      'irão com grande dedicação mencionar a clara depois.',
      'iria de forma paciente citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de olhos atentos escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de ouvidos atentos mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com a mente serena enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com o espírito sereno transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou sem qualquer pressa responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai sem qualquer dúvida digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria com toda a dedicação compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou com muita dedicação falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão com bastante zelo mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-12 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou tolerante escrever para a clara depois.',
      'vai flexível mandar mensagem pra rosa depois.',
      'irão adaptável enviar no whatsapp para a esperança depois.',
      'vamos resiliente responder a rosa depois.',
      'irei perseverante retornar mensagem pra marco depois.',
      'irá determinado digitar para a clara depois.',
      'vão corajoso teclar para a rosa depois.',
      'iria otimista transmitir para a clara depois.',
      'iriam esperançoso avisar para a clara depois.',
      'iríamos generoso publicar para a rosa depois.',
      'vou solidário encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou tolerante compartilhar com a rosa depois.',
      'vai flexível chamar no whatsapp a rosa depois.',
      'iria adaptável digitar no whatsapp a clara depois.',
      'vou resiliente falar com a clara depois.',
      'vamos perseverante conversar com a rosa depois.',
      'irá determinado ligar para a esperança depois.',
      'vai corajoso perguntar para a clara depois.',
      'iria otimista perguntar pela clara depois.',
      'irão esperançoso procurar pelo marco depois.',
      'vai generoso encontrar a rosa depois.',
      'vou solidário conhecer a esperança depois.',
      'vamos tolerante atender o marco depois.',
      'irá flexível ajudar a clara depois.',
      'vão adaptável chamar a rosa depois.',
      'iria resiliente falar da clara depois.',
      'vou perseverante conversar sobre a clara depois.',
      'vai determinado comentar da clara depois.',
      'irão corajoso mencionar a clara depois.',
      'iria otimista citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou tolerante escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai flexível mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão adaptável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria resiliente transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou perseverante responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai determinado digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria corajoso compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou otimista falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão esperançoso mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-13 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de olhos vivos escrever para a clara depois.',
      'vai de ouvidos ligados mandar mensagem pra rosa depois.',
      'irão com a mente focada enviar no whatsapp para a esperança depois.',
      'vamos com o espírito aberto responder a rosa depois.',
      'irei sem receio algum retornar mensagem pra marco depois.',
      'irá sem temor algum digitar para a clara depois.',
      'vão com toda a disposição teclar para a rosa depois.',
      'iria com muita disposição transmitir para a clara depois.',
      'iriam com bastante dedicação avisar para a clara depois.',
      'iríamos com grande cuidado publicar para a rosa depois.',
      'vou de forma dedicada encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira dedicada compartilhar com a rosa depois.',
      'vai de forma cuidadosa chamar no whatsapp a rosa depois.',
      'iria com a alma serena digitar no whatsapp a clara depois.',
      'vou de coração disposto falar com a clara depois.',
      'vamos de sorriso leve conversar com a rosa depois.',
      'irá com o coração sereno ligar para a esperança depois.',
      'vai de alma serena perguntar para a clara depois.',
      'iria de olhos serenos perguntar pela clara depois.',
      'irão de olhos vivos procurar pelo marco depois.',
      'vai de ouvidos ligados encontrar a rosa depois.',
      'vou com a mente focada conhecer a esperança depois.',
      'vamos com o espírito aberto atender o marco depois.',
      'irá sem receio algum ajudar a clara depois.',
      'vão sem temor algum chamar a rosa depois.',
      'iria com toda a disposição falar da clara depois.',
      'vou com muita disposição conversar sobre a clara depois.',
      'vai com bastante dedicação comentar da clara depois.',
      'irão com grande cuidado mencionar a clara depois.',
      'iria de forma dedicada citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de olhos vivos escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de ouvidos ligados mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com a mente focada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com o espírito aberto transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou sem receio algum responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai sem temor algum digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria com toda a disposição compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou com muita disposição falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão com bastante dedicação mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-13 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou leal escrever para a clara depois.',
      'vai fiel mandar mensagem pra rosa depois.',
      'irão honesto enviar no whatsapp para a esperança depois.',
      'vamos íntegro responder a rosa depois.',
      'irei sincero retornar mensagem pra marco depois.',
      'irá transparente digitar para a clara depois.',
      'vão empático teclar para a rosa depois.',
      'iria compreensivo transmitir para a clara depois.',
      'iriam diplomático avisar para a clara depois.',
      'iríamos equilibrado publicar para a rosa depois.',
      'vou sensato encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou leal compartilhar com a rosa depois.',
      'vai fiel chamar no whatsapp a rosa depois.',
      'iria honesto digitar no whatsapp a clara depois.',
      'vou íntegro falar com a clara depois.',
      'vamos sincero conversar com a rosa depois.',
      'irá transparente ligar para a esperança depois.',
      'vai empático perguntar para a clara depois.',
      'iria compreensivo perguntar pela clara depois.',
      'irão diplomático procurar pelo marco depois.',
      'vai equilibrado encontrar a rosa depois.',
      'vou sensato conhecer a esperança depois.',
      'vamos leal atender o marco depois.',
      'irá fiel ajudar a clara depois.',
      'vão honesto chamar a rosa depois.',
      'iria íntegro falar da clara depois.',
      'vou sincero conversar sobre a clara depois.',
      'vai transparente comentar da clara depois.',
      'irão empático mencionar a clara depois.',
      'iria compreensivo citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou leal escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai fiel mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão honesto enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria íntegro transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou sincero responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai transparente digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria empático compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou compreensivo falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão diplomático mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-14 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de olhos firmes escrever para a clara depois.',
      'vai de ouvidos abertos mandar mensagem pra rosa depois.',
      'irão com a mente leve enviar no whatsapp para a esperança depois.',
      'vamos com o espírito leve responder a rosa depois.',
      'irei sem receio nenhum retornar mensagem pra marco depois.',
      'irá sem temor nenhum digitar para a clara depois.',
      'vão com toda a energia teclar para a rosa depois.',
      'iria com muita energia transmitir para a clara depois.',
      'iriam com bastante energia avisar para a clara depois.',
      'iríamos com grande energia publicar para a rosa depois.',
      'vou de forma enérgica encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira enérgica compartilhar com a rosa depois.',
      'vai de forma firme chamar no whatsapp a rosa depois.',
      'iria de coração firme digitar no whatsapp a clara depois.',
      'vou de sorriso sereno falar com a clara depois.',
      'vamos com o coração firme conversar com a rosa depois.',
      'irá de alma firme ligar para a esperança depois.',
      'vai de olhos tranquilos perguntar para a clara depois.',
      'iria de ouvidos firmes perguntar pela clara depois.',
      'irão de olhos firmes procurar pelo marco depois.',
      'vai de ouvidos abertos encontrar a rosa depois.',
      'vou com a mente leve conhecer a esperança depois.',
      'vamos com o espírito leve atender o marco depois.',
      'irá sem receio nenhum ajudar a clara depois.',
      'vão sem temor nenhum chamar a rosa depois.',
      'iria com toda a energia falar da clara depois.',
      'vou com muita energia conversar sobre a clara depois.',
      'vai com bastante energia comentar da clara depois.',
      'irão com grande energia mencionar a clara depois.',
      'iria de forma enérgica citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de olhos firmes escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de ouvidos abertos mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com a mente leve enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com o espírito leve transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou sem receio nenhum responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai sem temor nenhum digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria com toda a energia compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou com muita energia falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão com bastante energia mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-ADVERBIO-14 — prenome ambíguo com advérbio ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com advérbio intercalado', () => {
    const frases = [
      'vou contagiante escrever para a clara depois.',
      'vai inspirador mandar mensagem pra rosa depois.',
      'irão motivador enviar no whatsapp para a esperança depois.',
      'vamos encorajador responder a rosa depois.',
      'irei incentivador retornar mensagem pra marco depois.',
      'irá estimulante digitar para a clara depois.',
      'vão revigorante teclar para a rosa depois.',
      'iria edificante transmitir para a clara depois.',
      'iriam cativante avisar para a clara depois.',
      'iríamos envolvente publicar para a rosa depois.',
      'vou fascinante encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com advérbio ainda fora', () => {
    const frases = [
      'vou contagiante compartilhar com a rosa depois.',
      'vai inspirador chamar no whatsapp a rosa depois.',
      'iria motivador digitar no whatsapp a clara depois.',
      'vou encorajador falar com a clara depois.',
      'vamos incentivador conversar com a rosa depois.',
      'irá estimulante ligar para a esperança depois.',
      'vai revigorante perguntar para a clara depois.',
      'iria edificante perguntar pela clara depois.',
      'irão cativante procurar pelo marco depois.',
      'vai envolvente encontrar a rosa depois.',
      'vou fascinante conhecer a esperança depois.',
      'vamos contagiante atender o marco depois.',
      'irá inspirador ajudar a clara depois.',
      'vão motivador chamar a rosa depois.',
      'iria encorajador falar da clara depois.',
      'vou incentivador conversar sobre a clara depois.',
      'vai estimulante comentar da clara depois.',
      'irão revigorante mencionar a clara depois.',
      'iria edificante citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com advérbio ainda fora segue preservado', () => {
    expect(redactBasicPii('vou contagiante escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai inspirador mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão motivador enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria encorajador transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou incentivador responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai estimulante digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria revigorante compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou edificante falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão cativante mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-15 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com o coração aberto escrever para a clara depois.',
      'vai com os braços abertos mandar mensagem pra rosa depois.',
      'irão com muita calma enviar no whatsapp para a esperança depois.',
      'vamos com bastante calma responder a rosa depois.',
      'irei de espírito leve retornar mensagem pra marco depois.',
      'irá sem medo nenhum digitar para a clara depois.',
      'vão com toda a confiança teclar para a rosa depois.',
      'iria com muita confiança transmitir para a clara depois.',
      'iriam de forma confiante avisar para a clara depois.',
      'iríamos com toda a serenidade publicar para a rosa depois.',
      'vou de boa vontade encaminhar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com o coração aberto compartilhar com a rosa depois.',
      'vai com os braços abertos chamar no whatsapp a rosa depois.',
      'iria com muita calma digitar no whatsapp a clara depois.',
      'vou com bastante calma falar com a clara depois.',
      'vamos de espírito leve conversar com a rosa depois.',
      'irá sem medo nenhum ligar para a esperança depois.',
      'vai com toda a confiança perguntar para a clara depois.',
      'iria com muita confiança perguntar pela clara depois.',
      'irão de forma confiante procurar pelo marco depois.',
      'vai com toda a serenidade encontrar a rosa depois.',
      'vou de boa vontade conhecer a esperança depois.',
      'vamos com o coração aberto atender o marco depois.',
      'irá com os braços abertos ajudar a clara depois.',
      'vão com muita calma chamar a rosa depois.',
      'iria com bastante calma falar da clara depois.',
      'vou de espírito leve conversar sobre a clara depois.',
      'vai sem medo nenhum comentar da clara depois.',
      'irão com toda a confiança mencionar a clara depois.',
      'iria com muita confiança citar a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com o coração aberto escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com os braços abertos mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com muita calma enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com bastante calma transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou de espírito leve responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai sem medo nenhum digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria com toda a confiança compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou com muita confiança falar da vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('irão de forma confiante mencionar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-16 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou sem medo algum escrever para a clara depois.',
      'vai com muita serenidade mandar mensagem pra rosa depois.',
      'irão de maneira leve enviar no whatsapp para a esperança depois.',
      'vamos com boa vontade responder a rosa depois.',
      'irei com muito carinho retornar mensagem pra marco depois.',
      'irá de forma carinhosa digitar para a clara depois.',
      'vão com toda a gentileza teclar para a rosa depois.',
      'iria de forma gentil transmitir para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou sem medo algum compartilhar com a rosa depois.',
      'vai com muita serenidade chamar no whatsapp a rosa depois.',
      'iria de maneira leve digitar no whatsapp a clara depois.',
      'vou com boa vontade falar com a clara depois.',
      'vamos com muito carinho conversar com a rosa depois.',
      'irá de forma carinhosa ligar para a esperança depois.',
      'vai com toda a gentileza perguntar para a clara depois.',
      'iria de forma gentil perguntar pela clara depois.',
      'irão sem medo algum procurar pelo marco depois.',
      'vai com muita serenidade encontrar a rosa depois.',
      'vou de maneira leve conhecer a esperança depois.',
      'vamos com boa vontade atender o marco depois.',
      'irá com muito carinho ajudar a clara depois.',
      'vão de forma carinhosa chamar a rosa depois.',
      'iria com toda a gentileza falar da clara depois.',
      'vou de forma gentil conversar sobre a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou sem medo algum escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita serenidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de maneira leve enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com boa vontade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com muito carinho responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de forma carinhosa digitar a clara explicação depois.')).toContain('clara explicação');
    expect(redactBasicPii('iria com toda a gentileza compartilhar com a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('vou de forma gentil falar da vitória do time depois.')).toContain('vitória');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-17 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com muita gentileza escrever para a clara depois.',
      'vai de maneira gentil mandar mensagem pra rosa depois.',
      'irão com bastante serenidade enviar no whatsapp para a esperança depois.',
      'vamos com bastante carinho responder a rosa depois.',
      'irei de maneira carinhosa retornar mensagem pra marco depois.',
      'irá com muita leveza digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com muita gentileza compartilhar com a rosa depois.',
      'vai de maneira gentil chamar no whatsapp a rosa depois.',
      'iria com bastante serenidade digitar no whatsapp a clara depois.',
      'vou com bastante carinho falar com a clara depois.',
      'vamos de maneira carinhosa conversar com a rosa depois.',
      'irá com muita leveza ligar para a esperança depois.',
      'vai com muita gentileza perguntar para a clara depois.',
      'iria de maneira gentil perguntar pela clara depois.',
      'irão com bastante serenidade procurar pelo marco depois.',
      'vai com bastante carinho encontrar a rosa depois.',
      'vou de maneira carinhosa conhecer a esperança depois.',
      'vamos com muita leveza atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com muita gentileza escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de maneira gentil mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com bastante serenidade enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com bastante carinho transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou de maneira carinhosa responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com muita leveza digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-18 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com bastante gentileza escrever para a clara depois.',
      'vai com muita delicadeza mandar mensagem pra rosa depois.',
      'irão de maneira delicada enviar no whatsapp para a esperança depois.',
      'vamos com bastante leveza responder a rosa depois.',
      'irei com muita ternura retornar mensagem pra marco depois.',
      'irá de maneira terna digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com bastante gentileza compartilhar com a rosa depois.',
      'vai com muita delicadeza chamar no whatsapp a rosa depois.',
      'iria de maneira delicada digitar no whatsapp a clara depois.',
      'vou com bastante leveza falar com a clara depois.',
      'vamos com muita ternura conversar com a rosa depois.',
      'irá de maneira terna ligar para a esperança depois.',
      'vai com bastante gentileza perguntar para a clara depois.',
      'iria com muita delicadeza perguntar pela clara depois.',
      'irão de maneira delicada procurar pelo marco depois.',
      'vai com bastante leveza encontrar a rosa depois.',
      'vou com muita ternura conhecer a esperança depois.',
      'vamos de maneira terna atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com bastante gentileza escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita delicadeza mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de maneira delicada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com bastante leveza transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com muita ternura responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de maneira terna digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-19 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com bastante delicadeza escrever para a clara depois.',
      'vai de forma delicada mandar mensagem pra rosa depois.',
      'irão com bastante ternura enviar no whatsapp para a esperança depois.',
      'vamos de forma terna responder a rosa depois.',
      'irei com muita doçura retornar mensagem pra marco depois.',
      'irá de maneira doce digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com bastante delicadeza compartilhar com a rosa depois.',
      'vai de forma delicada chamar no whatsapp a rosa depois.',
      'iria com bastante ternura digitar no whatsapp a clara depois.',
      'vou de forma terna falar com a clara depois.',
      'vamos com muita doçura conversar com a rosa depois.',
      'irá de maneira doce ligar para a esperança depois.',
      'vai com bastante delicadeza perguntar para a clara depois.',
      'iria de forma delicada perguntar pela clara depois.',
      'irão com bastante ternura procurar pelo marco depois.',
      'vai de forma terna encontrar a rosa depois.',
      'vou com muita doçura conhecer a esperança depois.',
      'vamos de maneira doce atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com bastante delicadeza escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de forma delicada mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com bastante ternura enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de forma terna transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com muita doçura responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de maneira doce digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-20 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com bastante doçura escrever para a clara depois.',
      'vai de forma doce mandar mensagem pra rosa depois.',
      'irão com muito afeto enviar no whatsapp para a esperança depois.',
      'vamos de maneira afetuosa responder a rosa depois.',
      'irei com bastante afeto retornar mensagem pra marco depois.',
      'irá de forma afetuosa digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com bastante doçura compartilhar com a rosa depois.',
      'vai de forma doce chamar no whatsapp a rosa depois.',
      'iria com muito afeto digitar no whatsapp a clara depois.',
      'vou de maneira afetuosa falar com a clara depois.',
      'vamos com bastante afeto conversar com a rosa depois.',
      'irá de forma afetuosa ligar para a esperança depois.',
      'vai com bastante doçura perguntar para a clara depois.',
      'iria de forma doce perguntar pela clara depois.',
      'irão com muito afeto procurar pelo marco depois.',
      'vai de maneira afetuosa encontrar a rosa depois.',
      'vou com bastante afeto conhecer a esperança depois.',
      'vamos de forma afetuosa atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com bastante doçura escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de forma doce mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com muito afeto enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de maneira afetuosa transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante afeto responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de forma afetuosa digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-21 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com todo o afeto escrever para a clara depois.',
      'vai com toda a doçura mandar mensagem pra rosa depois.',
      'irão com grande afeto enviar no whatsapp para a esperança depois.',
      'vamos de forma afetiva responder a rosa depois.',
      'irei de maneira afetiva retornar mensagem pra marco depois.',
      'irá com grande doçura digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com todo o afeto compartilhar com a rosa depois.',
      'vai com toda a doçura chamar no whatsapp a rosa depois.',
      'iria com grande afeto digitar no whatsapp a clara depois.',
      'vou de forma afetiva falar com a clara depois.',
      'vamos de maneira afetiva conversar com a rosa depois.',
      'irá com grande doçura ligar para a esperança depois.',
      'vai com todo o afeto perguntar para a clara depois.',
      'iria com toda a doçura perguntar pela clara depois.',
      'irão com grande afeto procurar pelo marco depois.',
      'vai de forma afetiva encontrar a rosa depois.',
      'vou de maneira afetiva conhecer a esperança depois.',
      'vamos com grande doçura atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com todo o afeto escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com toda a doçura mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com grande afeto enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de forma afetiva transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou de maneira afetiva responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com grande doçura digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-22 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com toda a ternura escrever para a clara depois.',
      'vai com grande ternura mandar mensagem pra rosa depois.',
      'irão de maneira amorosa enviar no whatsapp para a esperança depois.',
      'vamos com muito amor responder a rosa depois.',
      'irei de forma amorosa retornar mensagem pra marco depois.',
      'irá com grande carinho digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com toda a ternura compartilhar com a rosa depois.',
      'vai com grande ternura chamar no whatsapp a rosa depois.',
      'iria de maneira amorosa digitar no whatsapp a clara depois.',
      'vou com muito amor falar com a clara depois.',
      'vamos de forma amorosa conversar com a rosa depois.',
      'irá com grande carinho ligar para a esperança depois.',
      'vai com toda a ternura perguntar para a clara depois.',
      'iria com grande ternura perguntar pela clara depois.',
      'irão de maneira amorosa procurar pelo marco depois.',
      'vai com muito amor encontrar a rosa depois.',
      'vou de forma amorosa conhecer a esperança depois.',
      'vamos com grande carinho atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com toda a ternura escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com grande ternura mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de maneira amorosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com muito amor transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou de forma amorosa responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com grande carinho digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-23 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com todo o amor escrever para a clara depois.',
      'vai com bastante amor mandar mensagem pra rosa depois.',
      'irão com grande amor enviar no whatsapp para a esperança depois.',
      'vamos com toda a afeição responder a rosa depois.',
      'irei com grande afeição retornar mensagem pra marco depois.',
      'irá com muito apreço digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com todo o amor compartilhar com a rosa depois.',
      'vai com bastante amor chamar no whatsapp a rosa depois.',
      'iria com grande amor digitar no whatsapp a clara depois.',
      'vou com toda a afeição falar com a clara depois.',
      'vamos com grande afeição conversar com a rosa depois.',
      'irá com muito apreço ligar para a esperança depois.',
      'vai com todo o amor perguntar para a clara depois.',
      'iria com bastante amor perguntar pela clara depois.',
      'irão com grande amor procurar pelo marco depois.',
      'vai com toda a afeição encontrar a rosa depois.',
      'vou com grande afeição conhecer a esperança depois.',
      'vamos com muito apreço atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com todo o amor escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com bastante amor mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com grande amor enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com toda a afeição transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com grande afeição responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com muito apreço digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-24 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou com grande apreço escrever para a clara depois.',
      'vai de maneira calorosa mandar mensagem pra rosa depois.',
      'irão com bastante afeição enviar no whatsapp para a esperança depois.',
      'vamos com todo o apreço responder a rosa depois.',
      'irei com bastante apreço retornar mensagem pra marco depois.',
      'irá de forma calorosa digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou com grande apreço compartilhar com a rosa depois.',
      'vai de maneira calorosa chamar no whatsapp a rosa depois.',
      'iria com bastante afeição digitar no whatsapp a clara depois.',
      'vou com todo o apreço falar com a clara depois.',
      'vamos com bastante apreço conversar com a rosa depois.',
      'irá de forma calorosa ligar para a esperança depois.',
      'vai com grande apreço perguntar para a clara depois.',
      'iria de maneira calorosa perguntar pela clara depois.',
      'irão com bastante afeição procurar pelo marco depois.',
      'vai com todo o apreço encontrar a rosa depois.',
      'vou com bastante apreço conhecer a esperança depois.',
      'vamos de forma calorosa atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou com grande apreço escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai de maneira calorosa mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão com bastante afeição enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com todo o apreço transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante apreço responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de forma calorosa digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-25 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira acolhedora escrever para a clara depois.',
      'vai com muito acolhimento mandar mensagem pra rosa depois.',
      'irão de forma acolhedora enviar no whatsapp para a esperança depois.',
      'vamos com grande acolhimento responder a rosa depois.',
      'irei com bastante acolhimento retornar mensagem pra marco depois.',
      'irá com todo o acolhimento digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira acolhedora compartilhar com a rosa depois.',
      'vai com muito acolhimento chamar no whatsapp a rosa depois.',
      'iria de forma acolhedora digitar no whatsapp a clara depois.',
      'vou com grande acolhimento falar com a clara depois.',
      'vamos com bastante acolhimento conversar com a rosa depois.',
      'irá com todo o acolhimento ligar para a esperança depois.',
      'vai de maneira acolhedora perguntar para a clara depois.',
      'iria com muito acolhimento perguntar pela clara depois.',
      'irão de forma acolhedora procurar pelo marco depois.',
      'vai com grande acolhimento encontrar a rosa depois.',
      'vou com bastante acolhimento conhecer a esperança depois.',
      'vamos com todo o acolhimento atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira acolhedora escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito acolhimento mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma acolhedora enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande acolhimento transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante acolhimento responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o acolhimento digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-26 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira receptiva escrever para a clara depois.',
      'vai com muita receptividade mandar mensagem pra rosa depois.',
      'irão de forma receptiva enviar no whatsapp para a esperança depois.',
      'vamos com grande receptividade responder a rosa depois.',
      'irei com bastante receptividade retornar mensagem pra marco depois.',
      'irá com toda a receptividade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira receptiva compartilhar com a rosa depois.',
      'vai com muita receptividade chamar no whatsapp a rosa depois.',
      'iria de forma receptiva digitar no whatsapp a clara depois.',
      'vou com grande receptividade falar com a clara depois.',
      'vamos com bastante receptividade conversar com a rosa depois.',
      'irá com toda a receptividade ligar para a esperança depois.',
      'vai de maneira receptiva perguntar para a clara depois.',
      'iria com muita receptividade perguntar pela clara depois.',
      'irão de forma receptiva procurar pelo marco depois.',
      'vai com grande receptividade encontrar a rosa depois.',
      'vou com bastante receptividade conhecer a esperança depois.',
      'vamos com toda a receptividade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira receptiva escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita receptividade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma receptiva enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande receptividade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante receptividade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a receptividade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-27 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira hospitaleira escrever para a clara depois.',
      'vai com muita hospitalidade mandar mensagem pra rosa depois.',
      'irão de forma hospitaleira enviar no whatsapp para a esperança depois.',
      'vamos com grande hospitalidade responder a rosa depois.',
      'irei com bastante hospitalidade retornar mensagem pra marco depois.',
      'irá com toda a hospitalidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira hospitaleira compartilhar com a rosa depois.',
      'vai com muita hospitalidade chamar no whatsapp a rosa depois.',
      'iria de forma hospitaleira digitar no whatsapp a clara depois.',
      'vou com grande hospitalidade falar com a clara depois.',
      'vamos com bastante hospitalidade conversar com a rosa depois.',
      'irá com toda a hospitalidade ligar para a esperança depois.',
      'vai de maneira hospitaleira perguntar para a clara depois.',
      'iria com muita hospitalidade perguntar pela clara depois.',
      'irão de forma hospitaleira procurar pelo marco depois.',
      'vai com grande hospitalidade encontrar a rosa depois.',
      'vou com bastante hospitalidade conhecer a esperança depois.',
      'vamos com toda a hospitalidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira hospitaleira escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita hospitalidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma hospitaleira enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande hospitalidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante hospitalidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a hospitalidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-28 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira cordial escrever para a clara depois.',
      'vai com muita cordialidade mandar mensagem pra rosa depois.',
      'irão de forma cordial enviar no whatsapp para a esperança depois.',
      'vamos com grande cordialidade responder a rosa depois.',
      'irei com bastante cordialidade retornar mensagem pra marco depois.',
      'irá com toda a cordialidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira cordial compartilhar com a rosa depois.',
      'vai com muita cordialidade chamar no whatsapp a rosa depois.',
      'iria de forma cordial digitar no whatsapp a clara depois.',
      'vou com grande cordialidade falar com a clara depois.',
      'vamos com bastante cordialidade conversar com a rosa depois.',
      'irá com toda a cordialidade ligar para a esperança depois.',
      'vai de maneira cordial perguntar para a clara depois.',
      'iria com muita cordialidade perguntar pela clara depois.',
      'irão de forma cordial procurar pelo marco depois.',
      'vai com grande cordialidade encontrar a rosa depois.',
      'vou com bastante cordialidade conhecer a esperança depois.',
      'vamos com toda a cordialidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira cordial escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita cordialidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma cordial enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande cordialidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante cordialidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a cordialidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-29 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira amável escrever para a clara depois.',
      'vai com muita amabilidade mandar mensagem pra rosa depois.',
      'irão de forma amável enviar no whatsapp para a esperança depois.',
      'vamos com grande amabilidade responder a rosa depois.',
      'irei com bastante amabilidade retornar mensagem pra marco depois.',
      'irá com toda a amabilidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira amável compartilhar com a rosa depois.',
      'vai com muita amabilidade chamar no whatsapp a rosa depois.',
      'iria de forma amável digitar no whatsapp a clara depois.',
      'vou com grande amabilidade falar com a clara depois.',
      'vamos com bastante amabilidade conversar com a rosa depois.',
      'irá com toda a amabilidade ligar para a esperança depois.',
      'vai de maneira amável perguntar para a clara depois.',
      'iria com muita amabilidade perguntar pela clara depois.',
      'irão de forma amável procurar pelo marco depois.',
      'vai com grande amabilidade encontrar a rosa depois.',
      'vou com bastante amabilidade conhecer a esperança depois.',
      'vamos com toda a amabilidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira amável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita amabilidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma amável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande amabilidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante amabilidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a amabilidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-30 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira simpática escrever para a clara depois.',
      'vai com muita simpatia mandar mensagem pra rosa depois.',
      'irão de forma simpática enviar no whatsapp para a esperança depois.',
      'vamos com grande simpatia responder a rosa depois.',
      'irei com bastante simpatia retornar mensagem pra marco depois.',
      'irá com toda a simpatia digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira simpática compartilhar com a rosa depois.',
      'vai com muita simpatia chamar no whatsapp a rosa depois.',
      'iria de forma simpática digitar no whatsapp a clara depois.',
      'vou com grande simpatia falar com a clara depois.',
      'vamos com bastante simpatia conversar com a rosa depois.',
      'irá com toda a simpatia ligar para a esperança depois.',
      'vai de maneira simpática perguntar para a clara depois.',
      'iria com muita simpatia perguntar pela clara depois.',
      'irão de forma simpática procurar pelo marco depois.',
      'vai com grande simpatia encontrar a rosa depois.',
      'vou com bastante simpatia conhecer a esperança depois.',
      'vamos com toda a simpatia atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira simpática escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita simpatia mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma simpática enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande simpatia transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante simpatia responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a simpatia digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-31 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira afável escrever para a clara depois.',
      'vai com muita afabilidade mandar mensagem pra rosa depois.',
      'irão de forma afável enviar no whatsapp para a esperança depois.',
      'vamos com grande afabilidade responder a rosa depois.',
      'irei com bastante afabilidade retornar mensagem pra marco depois.',
      'irá com toda a afabilidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira afável compartilhar com a rosa depois.',
      'vai com muita afabilidade chamar no whatsapp a rosa depois.',
      'iria de forma afável digitar no whatsapp a clara depois.',
      'vou com grande afabilidade falar com a clara depois.',
      'vamos com bastante afabilidade conversar com a rosa depois.',
      'irá com toda a afabilidade ligar para a esperança depois.',
      'vai de maneira afável perguntar para a clara depois.',
      'iria com muita afabilidade perguntar pela clara depois.',
      'irão de forma afável procurar pelo marco depois.',
      'vai com grande afabilidade encontrar a rosa depois.',
      'vou com bastante afabilidade conhecer a esperança depois.',
      'vamos com toda a afabilidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira afável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita afabilidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma afável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande afabilidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante afabilidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a afabilidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-32 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira amigável escrever para a clara depois.',
      'vai com muita amigabilidade mandar mensagem pra rosa depois.',
      'irão de forma amigável enviar no whatsapp para a esperança depois.',
      'vamos com grande amigabilidade responder a rosa depois.',
      'irei com bastante amigabilidade retornar mensagem pra marco depois.',
      'irá com toda a amigabilidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira amigável compartilhar com a rosa depois.',
      'vai com muita amigabilidade chamar no whatsapp a rosa depois.',
      'iria de forma amigável digitar no whatsapp a clara depois.',
      'vou com grande amigabilidade falar com a clara depois.',
      'vamos com bastante amigabilidade conversar com a rosa depois.',
      'irá com toda a amigabilidade ligar para a esperança depois.',
      'vai de maneira amigável perguntar para a clara depois.',
      'iria com muita amigabilidade perguntar pela clara depois.',
      'irão de forma amigável procurar pelo marco depois.',
      'vai com grande amigabilidade encontrar a rosa depois.',
      'vou com bastante amigabilidade conhecer a esperança depois.',
      'vamos com toda a amigabilidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira amigável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita amigabilidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma amigável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande amigabilidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante amigabilidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a amigabilidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-33 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira cortês escrever para a clara depois.',
      'vai com muita cortesia mandar mensagem pra rosa depois.',
      'irão de forma cortês enviar no whatsapp para a esperança depois.',
      'vamos com grande cortesia responder a rosa depois.',
      'irei com bastante cortesia retornar mensagem pra marco depois.',
      'irá com toda a cortesia digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira cortês compartilhar com a rosa depois.',
      'vai com muita cortesia chamar no whatsapp a rosa depois.',
      'iria de forma cortês digitar no whatsapp a clara depois.',
      'vou com grande cortesia falar com a clara depois.',
      'vamos com bastante cortesia conversar com a rosa depois.',
      'irá com toda a cortesia ligar para a esperança depois.',
      'vai de maneira cortês perguntar para a clara depois.',
      'iria com muita cortesia perguntar pela clara depois.',
      'irão de forma cortês procurar pelo marco depois.',
      'vai com grande cortesia encontrar a rosa depois.',
      'vou com bastante cortesia conhecer a esperança depois.',
      'vamos com toda a cortesia atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira cortês escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita cortesia mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma cortês enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande cortesia transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante cortesia responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a cortesia digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-34 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira educada escrever para a clara depois.',
      'vai com muita educação mandar mensagem pra rosa depois.',
      'irão de forma educada enviar no whatsapp para a esperança depois.',
      'vamos com grande educação responder a rosa depois.',
      'irei com bastante educação retornar mensagem pra marco depois.',
      'irá com toda a educação digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira educada compartilhar com a rosa depois.',
      'vai com muita educação chamar no whatsapp a rosa depois.',
      'iria de forma educada digitar no whatsapp a clara depois.',
      'vou com grande educação falar com a clara depois.',
      'vamos com bastante educação conversar com a rosa depois.',
      'irá com toda a educação ligar para a esperança depois.',
      'vai de maneira educada perguntar para a clara depois.',
      'iria com muita educação perguntar pela clara depois.',
      'irão de forma educada procurar pelo marco depois.',
      'vai com grande educação encontrar a rosa depois.',
      'vou com bastante educação conhecer a esperança depois.',
      'vamos com toda a educação atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira educada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita educação mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma educada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande educação transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante educação responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a educação digitar a clara explicação depois.')).toContain('clara explicação');
  });
});
describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-35 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira generosa escrever para a clara depois.',
      'vai com muita generosidade mandar mensagem pra rosa depois.',
      'irão de forma generosa enviar no whatsapp para a esperança depois.',
      'vamos com grande generosidade responder a rosa depois.',
      'irei com bastante generosidade retornar mensagem pra marco depois.',
      'irá com toda a generosidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira generosa compartilhar com a rosa depois.',
      'vai com muita generosidade chamar no whatsapp a rosa depois.',
      'iria de forma generosa digitar no whatsapp a clara depois.',
      'vou com grande generosidade falar com a clara depois.',
      'vamos com bastante generosidade conversar com a rosa depois.',
      'irá com toda a generosidade ligar para a esperança depois.',
      'vai de maneira generosa perguntar para a clara depois.',
      'iria com muita generosidade perguntar pela clara depois.',
      'irão de forma generosa procurar pelo marco depois.',
      'vai com grande generosidade encontrar a rosa depois.',
      'vou com bastante generosidade conhecer a esperança depois.',
      'vamos com toda a generosidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira generosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita generosidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma generosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande generosidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante generosidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a generosidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});
describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-36 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira bondosa escrever para a clara depois.',
      'vai com muita bondade mandar mensagem pra rosa depois.',
      'irão de forma bondosa enviar no whatsapp para a esperança depois.',
      'vamos com grande bondade responder a rosa depois.',
      'irei com bastante bondade retornar mensagem pra marco depois.',
      'irá com toda a bondade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira bondosa compartilhar com a rosa depois.',
      'vai com muita bondade chamar no whatsapp a rosa depois.',
      'iria de forma bondosa digitar no whatsapp a clara depois.',
      'vou com grande bondade falar com a clara depois.',
      'vamos com bastante bondade conversar com a rosa depois.',
      'irá com toda a bondade ligar para a esperança depois.',
      'vai de maneira bondosa perguntar para a clara depois.',
      'iria com muita bondade perguntar pela clara depois.',
      'irão de forma bondosa procurar pelo marco depois.',
      'vai com grande bondade encontrar a rosa depois.',
      'vou com bastante bondade conhecer a esperança depois.',
      'vamos com toda a bondade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira bondosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita bondade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma bondosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande bondade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante bondade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a bondade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-37 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira benevolente escrever para a clara depois.',
      'vai com muita benevolência mandar mensagem pra rosa depois.',
      'irão de forma benevolente enviar no whatsapp para a esperança depois.',
      'vamos com grande benevolência responder a rosa depois.',
      'irei com bastante benevolência retornar mensagem pra marco depois.',
      'irá com toda a benevolência digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira benevolente compartilhar com a rosa depois.',
      'vai com muita benevolência chamar no whatsapp a rosa depois.',
      'iria de forma benevolente digitar no whatsapp a clara depois.',
      'vou com grande benevolência falar com a clara depois.',
      'vamos com bastante benevolência conversar com a rosa depois.',
      'irá com toda a benevolência ligar para a esperança depois.',
      'vai de maneira benevolente perguntar para a clara depois.',
      'iria com muita benevolência perguntar pela clara depois.',
      'irão de forma benevolente procurar pelo marco depois.',
      'vai com grande benevolência encontrar a rosa depois.',
      'vou com bastante benevolência conhecer a esperança depois.',
      'vamos com toda a benevolência atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira benevolente escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita benevolência mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma benevolente enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande benevolência transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante benevolência responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a benevolência digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-38 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira altruísta escrever para a clara depois.',
      'vai com muito altruísmo mandar mensagem pra rosa depois.',
      'irão de forma altruísta enviar no whatsapp para a esperança depois.',
      'vamos com grande altruísmo responder a rosa depois.',
      'irei com bastante altruísmo retornar mensagem pra marco depois.',
      'irá com todo o altruísmo digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira altruísta compartilhar com a rosa depois.',
      'vai com muito altruísmo chamar no whatsapp a rosa depois.',
      'iria de forma altruísta digitar no whatsapp a clara depois.',
      'vou com grande altruísmo falar com a clara depois.',
      'vamos com bastante altruísmo conversar com a rosa depois.',
      'irá com todo o altruísmo ligar para a esperança depois.',
      'vai de maneira altruísta perguntar para a clara depois.',
      'iria com muito altruísmo perguntar pela clara depois.',
      'irão de forma altruísta procurar pelo marco depois.',
      'vai com grande altruísmo encontrar a rosa depois.',
      'vou com bastante altruísmo conhecer a esperança depois.',
      'vamos com todo o altruísmo atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira altruísta escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito altruísmo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma altruísta enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande altruísmo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante altruísmo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o altruísmo digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-39 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira solidária escrever para a clara depois.',
      'vai com muita solidariedade mandar mensagem pra rosa depois.',
      'irão de forma solidária enviar no whatsapp para a esperança depois.',
      'vamos com grande solidariedade responder a rosa depois.',
      'irei com bastante solidariedade retornar mensagem pra marco depois.',
      'irá com toda a solidariedade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira solidária compartilhar com a rosa depois.',
      'vai com muita solidariedade chamar no whatsapp a rosa depois.',
      'iria de forma solidária digitar no whatsapp a clara depois.',
      'vou com grande solidariedade falar com a clara depois.',
      'vamos com bastante solidariedade conversar com a rosa depois.',
      'irá com toda a solidariedade ligar para a esperança depois.',
      'vai de maneira solidária perguntar para a clara depois.',
      'iria com muita solidariedade perguntar pela clara depois.',
      'irão de forma solidária procurar pelo marco depois.',
      'vai com grande solidariedade encontrar a rosa depois.',
      'vou com bastante solidariedade conhecer a esperança depois.',
      'vamos com toda a solidariedade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira solidária escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita solidariedade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma solidária enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande solidariedade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante solidariedade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a solidariedade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-40 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira prestativa escrever para a clara depois.',
      'vai com muita prestatividade mandar mensagem pra rosa depois.',
      'irão de forma prestativa enviar no whatsapp para a esperança depois.',
      'vamos com grande prestatividade responder a rosa depois.',
      'irei com bastante prestatividade retornar mensagem pra marco depois.',
      'irá com toda a prestatividade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira prestativa compartilhar com a rosa depois.',
      'vai com muita prestatividade chamar no whatsapp a rosa depois.',
      'iria de forma prestativa digitar no whatsapp a clara depois.',
      'vou com grande prestatividade falar com a clara depois.',
      'vamos com bastante prestatividade conversar com a rosa depois.',
      'irá com toda a prestatividade ligar para a esperança depois.',
      'vai de maneira prestativa perguntar para a clara depois.',
      'iria com muita prestatividade perguntar pela clara depois.',
      'irão de forma prestativa procurar pelo marco depois.',
      'vai com grande prestatividade encontrar a rosa depois.',
      'vou com bastante prestatividade conhecer a esperança depois.',
      'vamos com toda a prestatividade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira prestativa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita prestatividade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma prestativa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande prestatividade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante prestatividade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a prestatividade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-41 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira solícita escrever para a clara depois.',
      'vai com muita solicitude mandar mensagem pra rosa depois.',
      'irão de forma solícita enviar no whatsapp para a esperança depois.',
      'vamos com grande solicitude responder a rosa depois.',
      'irei com bastante solicitude retornar mensagem pra marco depois.',
      'irá com toda a solicitude digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira solícita compartilhar com a rosa depois.',
      'vai com muita solicitude chamar no whatsapp a rosa depois.',
      'iria de forma solícita digitar no whatsapp a clara depois.',
      'vou com grande solicitude falar com a clara depois.',
      'vamos com bastante solicitude conversar com a rosa depois.',
      'irá com toda a solicitude ligar para a esperança depois.',
      'vai de maneira solícita perguntar para a clara depois.',
      'iria com muita solicitude perguntar pela clara depois.',
      'irão de forma solícita procurar pelo marco depois.',
      'vai com grande solicitude encontrar a rosa depois.',
      'vou com bastante solicitude conhecer a esperança depois.',
      'vamos com toda a solicitude atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira solícita escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita solicitude mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma solícita enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande solicitude transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante solicitude responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a solicitude digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-42 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira diligente escrever para a clara depois.',
      'vai com muita diligência mandar mensagem pra rosa depois.',
      'irão de forma diligente enviar no whatsapp para a esperança depois.',
      'vamos com grande diligência responder a rosa depois.',
      'irei com bastante diligência retornar mensagem pra marco depois.',
      'irá com toda a diligência digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira diligente compartilhar com a rosa depois.',
      'vai com muita diligência chamar no whatsapp a rosa depois.',
      'iria de forma diligente digitar no whatsapp a clara depois.',
      'vou com grande diligência falar com a clara depois.',
      'vamos com bastante diligência conversar com a rosa depois.',
      'irá com toda a diligência ligar para a esperança depois.',
      'vai de maneira diligente perguntar para a clara depois.',
      'iria com muita diligência perguntar pela clara depois.',
      'irão de forma diligente procurar pelo marco depois.',
      'vai com grande diligência encontrar a rosa depois.',
      'vou com bastante diligência conhecer a esperança depois.',
      'vamos com toda a diligência atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira diligente escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita diligência mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma diligente enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande diligência transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante diligência responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a diligência digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-43 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira caprichosa escrever para a clara depois.',
      'vai com muito capricho mandar mensagem pra rosa depois.',
      'irão de forma caprichosa enviar no whatsapp para a esperança depois.',
      'vamos com grande capricho responder a rosa depois.',
      'irei com bastante capricho retornar mensagem pra marco depois.',
      'irá com todo o capricho digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira caprichosa compartilhar com a rosa depois.',
      'vai com muito capricho chamar no whatsapp a rosa depois.',
      'iria de forma caprichosa digitar no whatsapp a clara depois.',
      'vou com grande capricho falar com a clara depois.',
      'vamos com bastante capricho conversar com a rosa depois.',
      'irá com todo o capricho ligar para a esperança depois.',
      'vai de maneira caprichosa perguntar para a clara depois.',
      'iria com muito capricho perguntar pela clara depois.',
      'irão de forma caprichosa procurar pelo marco depois.',
      'vai com grande capricho encontrar a rosa depois.',
      'vou com bastante capricho conhecer a esperança depois.',
      'vamos com todo o capricho atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira caprichosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito capricho mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma caprichosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande capricho transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante capricho responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o capricho digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-44 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira organizada escrever para a clara depois.',
      'vai com muita organização mandar mensagem pra rosa depois.',
      'irão de forma organizada enviar no whatsapp para a esperança depois.',
      'vamos com grande organização responder a rosa depois.',
      'irei com bastante organização retornar mensagem pra marco depois.',
      'irá com toda a organização digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira organizada compartilhar com a rosa depois.',
      'vai com muita organização chamar no whatsapp a rosa depois.',
      'iria de forma organizada digitar no whatsapp a clara depois.',
      'vou com grande organização falar com a clara depois.',
      'vamos com bastante organização conversar com a rosa depois.',
      'irá com toda a organização ligar para a esperança depois.',
      'vai de maneira organizada perguntar para a clara depois.',
      'iria com muita organização perguntar pela clara depois.',
      'irão de forma organizada procurar pelo marco depois.',
      'vai com grande organização encontrar a rosa depois.',
      'vou com bastante organização conhecer a esperança depois.',
      'vamos com toda a organização atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira organizada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita organização mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma organizada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande organização transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante organização responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a organização digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-45 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira pontual escrever para a clara depois.',
      'vai com muita pontualidade mandar mensagem pra rosa depois.',
      'irão de forma pontual enviar no whatsapp para a esperança depois.',
      'vamos com grande pontualidade responder a rosa depois.',
      'irei com bastante pontualidade retornar mensagem pra marco depois.',
      'irá com toda a pontualidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira pontual compartilhar com a rosa depois.',
      'vai com muita pontualidade chamar no whatsapp a rosa depois.',
      'iria de forma pontual digitar no whatsapp a clara depois.',
      'vou com grande pontualidade falar com a clara depois.',
      'vamos com bastante pontualidade conversar com a rosa depois.',
      'irá com toda a pontualidade ligar para a esperança depois.',
      'vai de maneira pontual perguntar para a clara depois.',
      'iria com muita pontualidade perguntar pela clara depois.',
      'irão de forma pontual procurar pelo marco depois.',
      'vai com grande pontualidade encontrar a rosa depois.',
      'vou com bastante pontualidade conhecer a esperança depois.',
      'vamos com toda a pontualidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira pontual escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita pontualidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma pontual enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande pontualidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante pontualidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a pontualidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-46 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira metódica escrever para a clara depois.',
      'vai com muito método mandar mensagem pra rosa depois.',
      'irão de forma metódica enviar no whatsapp para a esperança depois.',
      'vamos com grande método responder a rosa depois.',
      'irei com bastante método retornar mensagem pra marco depois.',
      'irá com todo o método digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira metódica compartilhar com a rosa depois.',
      'vai com muito método chamar no whatsapp a rosa depois.',
      'iria de forma metódica digitar no whatsapp a clara depois.',
      'vou com grande método falar com a clara depois.',
      'vamos com bastante método conversar com a rosa depois.',
      'irá com todo o método ligar para a esperança depois.',
      'vai de maneira metódica perguntar para a clara depois.',
      'iria com muito método perguntar pela clara depois.',
      'irão de forma metódica procurar pelo marco depois.',
      'vai com grande método encontrar a rosa depois.',
      'vou com bastante método conhecer a esperança depois.',
      'vamos com todo o método atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira metódica escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito método mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma metódica enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande método transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante método responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o método digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-47 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira rigorosa escrever para a clara depois.',
      'vai com muito rigor mandar mensagem pra rosa depois.',
      'irão de forma rigorosa enviar no whatsapp para a esperança depois.',
      'vamos com grande rigor responder a rosa depois.',
      'irei com bastante rigor retornar mensagem pra marco depois.',
      'irá com todo o rigor digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira rigorosa compartilhar com a rosa depois.',
      'vai com muito rigor chamar no whatsapp a rosa depois.',
      'iria de forma rigorosa digitar no whatsapp a clara depois.',
      'vou com grande rigor falar com a clara depois.',
      'vamos com bastante rigor conversar com a rosa depois.',
      'irá com todo o rigor ligar para a esperança depois.',
      'vai de maneira rigorosa perguntar para a clara depois.',
      'iria com muito rigor perguntar pela clara depois.',
      'irão de forma rigorosa procurar pelo marco depois.',
      'vai com grande rigor encontrar a rosa depois.',
      'vou com bastante rigor conhecer a esperança depois.',
      'vamos com todo o rigor atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira rigorosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito rigor mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma rigorosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande rigor transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante rigor responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o rigor digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-48 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira criteriosa escrever para a clara depois.',
      'vai com muito critério mandar mensagem pra rosa depois.',
      'irão de forma criteriosa enviar no whatsapp para a esperança depois.',
      'vamos com grande critério responder a rosa depois.',
      'irei com bastante critério retornar mensagem pra marco depois.',
      'irá com todo o critério digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira criteriosa compartilhar com a rosa depois.',
      'vai com muito critério chamar no whatsapp a rosa depois.',
      'iria de forma criteriosa digitar no whatsapp a clara depois.',
      'vou com grande critério falar com a clara depois.',
      'vamos com bastante critério conversar com a rosa depois.',
      'irá com todo o critério ligar para a esperança depois.',
      'vai de maneira criteriosa perguntar para a clara depois.',
      'iria com muito critério perguntar pela clara depois.',
      'irão de forma criteriosa procurar pelo marco depois.',
      'vai com grande critério encontrar a rosa depois.',
      'vou com bastante critério conhecer a esperança depois.',
      'vamos com todo o critério atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira criteriosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito critério mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma criteriosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande critério transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante critério responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o critério digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-49 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira cautelosa escrever para a clara depois.',
      'vai com muita cautela mandar mensagem pra rosa depois.',
      'irão de forma cautelosa enviar no whatsapp para a esperança depois.',
      'vamos com grande cautela responder a rosa depois.',
      'irei com bastante cautela retornar mensagem pra marco depois.',
      'irá com toda a cautela digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira cautelosa compartilhar com a rosa depois.',
      'vai com muita cautela chamar no whatsapp a rosa depois.',
      'iria de forma cautelosa digitar no whatsapp a clara depois.',
      'vou com grande cautela falar com a clara depois.',
      'vamos com bastante cautela conversar com a rosa depois.',
      'irá com toda a cautela ligar para a esperança depois.',
      'vai de maneira cautelosa perguntar para a clara depois.',
      'iria com muita cautela perguntar pela clara depois.',
      'irão de forma cautelosa procurar pelo marco depois.',
      'vai com grande cautela encontrar a rosa depois.',
      'vou com bastante cautela conhecer a esperança depois.',
      'vamos com toda a cautela atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira cautelosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita cautela mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma cautelosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande cautela transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante cautela responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a cautela digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-50 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira prudente escrever para a clara depois.',
      'vai com muita prudência mandar mensagem pra rosa depois.',
      'irão de forma prudente enviar no whatsapp para a esperança depois.',
      'vamos com grande prudência responder a rosa depois.',
      'irei com bastante prudência retornar mensagem pra marco depois.',
      'irá com toda a prudência digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira prudente compartilhar com a rosa depois.',
      'vai com muita prudência chamar no whatsapp a rosa depois.',
      'iria de forma prudente digitar no whatsapp a clara depois.',
      'vou com grande prudência falar com a clara depois.',
      'vamos com bastante prudência conversar com a rosa depois.',
      'irá com toda a prudência ligar para a esperança depois.',
      'vai de maneira prudente perguntar para a clara depois.',
      'iria com muita prudência perguntar pela clara depois.',
      'irão de forma prudente procurar pelo marco depois.',
      'vai com grande prudência encontrar a rosa depois.',
      'vou com bastante prudência conhecer a esperança depois.',
      'vamos com toda a prudência atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira prudente escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita prudência mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma prudente enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande prudência transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante prudência responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a prudência digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-51 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira sensata escrever para a clara depois.',
      'vai com muita sensatez mandar mensagem pra rosa depois.',
      'irão de forma sensata enviar no whatsapp para a esperança depois.',
      'vamos com grande sensatez responder a rosa depois.',
      'irei com bastante sensatez retornar mensagem pra marco depois.',
      'irá com toda a sensatez digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira sensata compartilhar com a rosa depois.',
      'vai com muita sensatez chamar no whatsapp a rosa depois.',
      'iria de forma sensata digitar no whatsapp a clara depois.',
      'vou com grande sensatez falar com a clara depois.',
      'vamos com bastante sensatez conversar com a rosa depois.',
      'irá com toda a sensatez ligar para a esperança depois.',
      'vai de maneira sensata perguntar para a clara depois.',
      'iria com muita sensatez perguntar pela clara depois.',
      'irão de forma sensata procurar pelo marco depois.',
      'vai com grande sensatez encontrar a rosa depois.',
      'vou com bastante sensatez conhecer a esperança depois.',
      'vamos com toda a sensatez atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira sensata escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita sensatez mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma sensata enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande sensatez transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante sensatez responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a sensatez digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-52 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira equilibrada escrever para a clara depois.',
      'vai com muito equilíbrio mandar mensagem pra rosa depois.',
      'irão de forma equilibrada enviar no whatsapp para a esperança depois.',
      'vamos com grande equilíbrio responder a rosa depois.',
      'irei com bastante equilíbrio retornar mensagem pra marco depois.',
      'irá com todo o equilíbrio digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira equilibrada compartilhar com a rosa depois.',
      'vai com muito equilíbrio chamar no whatsapp a rosa depois.',
      'iria de forma equilibrada digitar no whatsapp a clara depois.',
      'vou com grande equilíbrio falar com a clara depois.',
      'vamos com bastante equilíbrio conversar com a rosa depois.',
      'irá com todo o equilíbrio ligar para a esperança depois.',
      'vai de maneira equilibrada perguntar para a clara depois.',
      'iria com muito equilíbrio perguntar pela clara depois.',
      'irão de forma equilibrada procurar pelo marco depois.',
      'vai com grande equilíbrio encontrar a rosa depois.',
      'vou com bastante equilíbrio conhecer a esperança depois.',
      'vamos com todo o equilíbrio atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira equilibrada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito equilíbrio mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma equilibrada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande equilíbrio transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante equilíbrio responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o equilíbrio digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-53 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira ponderada escrever para a clara depois.',
      'vai com muita ponderação mandar mensagem pra rosa depois.',
      'irão de forma ponderada enviar no whatsapp para a esperança depois.',
      'vamos com grande ponderação responder a rosa depois.',
      'irei com bastante ponderação retornar mensagem pra marco depois.',
      'irá com toda a ponderação digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira ponderada compartilhar com a rosa depois.',
      'vai com muita ponderação chamar no whatsapp a rosa depois.',
      'iria de forma ponderada digitar no whatsapp a clara depois.',
      'vou com grande ponderação falar com a clara depois.',
      'vamos com bastante ponderação conversar com a rosa depois.',
      'irá com toda a ponderação ligar para a esperança depois.',
      'vai de maneira ponderada perguntar para a clara depois.',
      'iria com muita ponderação perguntar pela clara depois.',
      'irão de forma ponderada procurar pelo marco depois.',
      'vai com grande ponderação encontrar a rosa depois.',
      'vou com bastante ponderação conhecer a esperança depois.',
      'vamos com toda a ponderação atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira ponderada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita ponderação mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma ponderada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande ponderação transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante ponderação responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a ponderação digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-54 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira tranquila escrever para a clara depois.',
      'vai com muita tranquilidade mandar mensagem pra rosa depois.',
      'irão de forma tranquila enviar no whatsapp para a esperança depois.',
      'vamos com grande tranquilidade responder a rosa depois.',
      'irei com bastante tranquilidade retornar mensagem pra marco depois.',
      'irá com toda a tranquilidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira tranquila compartilhar com a rosa depois.',
      'vai com muita tranquilidade chamar no whatsapp a rosa depois.',
      'iria de forma tranquila digitar no whatsapp a clara depois.',
      'vou com grande tranquilidade falar com a clara depois.',
      'vamos com bastante tranquilidade conversar com a rosa depois.',
      'irá com toda a tranquilidade ligar para a esperança depois.',
      'vai de maneira tranquila perguntar para a clara depois.',
      'iria com muita tranquilidade perguntar pela clara depois.',
      'irão de forma tranquila procurar pelo marco depois.',
      'vai com grande tranquilidade encontrar a rosa depois.',
      'vou com bastante tranquilidade conhecer a esperança depois.',
      'vamos com toda a tranquilidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira tranquila escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita tranquilidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma tranquila enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande tranquilidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante tranquilidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a tranquilidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-55 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira responsável escrever para a clara depois.',
      'vai com muita responsabilidade mandar mensagem pra rosa depois.',
      'irão de forma responsável enviar no whatsapp para a esperança depois.',
      'vamos com grande responsabilidade responder a rosa depois.',
      'irei com bastante responsabilidade retornar mensagem pra marco depois.',
      'irá com toda a responsabilidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira responsável compartilhar com a rosa depois.',
      'vai com muita responsabilidade chamar no whatsapp a rosa depois.',
      'iria de forma responsável digitar no whatsapp a clara depois.',
      'vou com grande responsabilidade falar com a clara depois.',
      'vamos com bastante responsabilidade conversar com a rosa depois.',
      'irá com toda a responsabilidade ligar para a esperança depois.',
      'vai de maneira responsável perguntar para a clara depois.',
      'iria com muita responsabilidade perguntar pela clara depois.',
      'irão de forma responsável procurar pelo marco depois.',
      'vai com grande responsabilidade encontrar a rosa depois.',
      'vou com bastante responsabilidade conhecer a esperança depois.',
      'vamos com toda a responsabilidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira responsável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita responsabilidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma responsável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande responsabilidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante responsabilidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a responsabilidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-56 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira comprometida escrever para a clara depois.',
      'vai com muito compromisso mandar mensagem pra rosa depois.',
      'irão de forma comprometida enviar no whatsapp para a esperança depois.',
      'vamos com grande compromisso responder a rosa depois.',
      'irei com bastante compromisso retornar mensagem pra marco depois.',
      'irá com todo o compromisso digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira comprometida compartilhar com a rosa depois.',
      'vai com muito compromisso chamar no whatsapp a rosa depois.',
      'iria de forma comprometida digitar no whatsapp a clara depois.',
      'vou com grande compromisso falar com a clara depois.',
      'vamos com bastante compromisso conversar com a rosa depois.',
      'irá com todo o compromisso ligar para a esperança depois.',
      'vai de maneira comprometida perguntar para a clara depois.',
      'iria com muito compromisso perguntar pela clara depois.',
      'irão de forma comprometida procurar pelo marco depois.',
      'vai com grande compromisso encontrar a rosa depois.',
      'vou com bastante compromisso conhecer a esperança depois.',
      'vamos com todo o compromisso atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira comprometida escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito compromisso mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma comprometida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande compromisso transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante compromisso responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o compromisso digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-57 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira aplicada escrever para a clara depois.',
      'vai com muita aplicação mandar mensagem pra rosa depois.',
      'irão de forma aplicada enviar no whatsapp para a esperança depois.',
      'vamos com grande aplicação responder a rosa depois.',
      'irei com bastante aplicação retornar mensagem pra marco depois.',
      'irá com toda a aplicação digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira aplicada compartilhar com a rosa depois.',
      'vai com muita aplicação chamar no whatsapp a rosa depois.',
      'iria de forma aplicada digitar no whatsapp a clara depois.',
      'vou com grande aplicação falar com a clara depois.',
      'vamos com bastante aplicação conversar com a rosa depois.',
      'irá com toda a aplicação ligar para a esperança depois.',
      'vai de maneira aplicada perguntar para a clara depois.',
      'iria com muita aplicação perguntar pela clara depois.',
      'irão de forma aplicada procurar pelo marco depois.',
      'vai com grande aplicação encontrar a rosa depois.',
      'vou com bastante aplicação conhecer a esperança depois.',
      'vamos com toda a aplicação atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira aplicada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita aplicação mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma aplicada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande aplicação transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante aplicação responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a aplicação digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-58 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira primorosa escrever para a clara depois.',
      'vai com muito primor mandar mensagem pra rosa depois.',
      'irão de forma primorosa enviar no whatsapp para a esperança depois.',
      'vamos com grande primor responder a rosa depois.',
      'irei com bastante primor retornar mensagem pra marco depois.',
      'irá com todo o primor digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira primorosa compartilhar com a rosa depois.',
      'vai com muito primor chamar no whatsapp a rosa depois.',
      'iria de forma primorosa digitar no whatsapp a clara depois.',
      'vou com grande primor falar com a clara depois.',
      'vamos com bastante primor conversar com a rosa depois.',
      'irá com todo o primor ligar para a esperança depois.',
      'vai de maneira primorosa perguntar para a clara depois.',
      'iria com muito primor perguntar pela clara depois.',
      'irão de forma primorosa procurar pelo marco depois.',
      'vai com grande primor encontrar a rosa depois.',
      'vou com bastante primor conhecer a esperança depois.',
      'vamos com todo o primor atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira primorosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito primor mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma primorosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande primor transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante primor responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o primor digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-59 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira esmerada escrever para a clara depois.',
      'vai com muito esmero mandar mensagem pra rosa depois.',
      'irão de forma esmerada enviar no whatsapp para a esperança depois.',
      'vamos com grande esmero responder a rosa depois.',
      'irei com bastante esmero retornar mensagem pra marco depois.',
      'irá com todo o esmero digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira esmerada compartilhar com a rosa depois.',
      'vai com muito esmero chamar no whatsapp a rosa depois.',
      'iria de forma esmerada digitar no whatsapp a clara depois.',
      'vou com grande esmero falar com a clara depois.',
      'vamos com bastante esmero conversar com a rosa depois.',
      'irá com todo o esmero ligar para a esperança depois.',
      'vai de maneira esmerada perguntar para a clara depois.',
      'iria com muito esmero perguntar pela clara depois.',
      'irão de forma esmerada procurar pelo marco depois.',
      'vai com grande esmero encontrar a rosa depois.',
      'vou com bastante esmero conhecer a esperança depois.',
      'vamos com todo o esmero atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira esmerada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito esmero mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma esmerada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande esmero transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante esmero responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o esmero digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-60 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira minuciosa escrever para a clara depois.',
      'vai com muita minúcia mandar mensagem pra rosa depois.',
      'irão de forma minuciosa enviar no whatsapp para a esperança depois.',
      'vamos com grande minúcia responder a rosa depois.',
      'irei com bastante minúcia retornar mensagem pra marco depois.',
      'irá com toda a minúcia digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira minuciosa compartilhar com a rosa depois.',
      'vai com muita minúcia chamar no whatsapp a rosa depois.',
      'iria de forma minuciosa digitar no whatsapp a clara depois.',
      'vou com grande minúcia falar com a clara depois.',
      'vamos com bastante minúcia conversar com a rosa depois.',
      'irá com toda a minúcia ligar para a esperança depois.',
      'vai de maneira minuciosa perguntar para a clara depois.',
      'iria com muita minúcia perguntar pela clara depois.',
      'irão de forma minuciosa procurar pelo marco depois.',
      'vai com grande minúcia encontrar a rosa depois.',
      'vou com bastante minúcia conhecer a esperança depois.',
      'vamos com toda a minúcia atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira minuciosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita minúcia mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma minuciosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande minúcia transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante minúcia responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a minúcia digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-61 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira detalhada escrever para a clara depois.',
      'vai com muito detalhe mandar mensagem pra rosa depois.',
      'irão de forma detalhada enviar no whatsapp para a esperança depois.',
      'vamos com grande detalhe responder a rosa depois.',
      'irei com bastante detalhe retornar mensagem pra marco depois.',
      'irá com todo o detalhe digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira detalhada compartilhar com a rosa depois.',
      'vai com muito detalhe chamar no whatsapp a rosa depois.',
      'iria de forma detalhada digitar no whatsapp a clara depois.',
      'vou com grande detalhe falar com a clara depois.',
      'vamos com bastante detalhe conversar com a rosa depois.',
      'irá com todo o detalhe ligar para a esperança depois.',
      'vai de maneira detalhada perguntar para a clara depois.',
      'iria com muito detalhe perguntar pela clara depois.',
      'irão de forma detalhada procurar pelo marco depois.',
      'vai com grande detalhe encontrar a rosa depois.',
      'vou com bastante detalhe conhecer a esperança depois.',
      'vamos com todo o detalhe atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira detalhada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito detalhe mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma detalhada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande detalhe transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante detalhe responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o detalhe digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-62 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira zelosa escrever para a clara depois.',
      'vai com muito zelo mandar mensagem pra rosa depois.',
      'irão de forma zelosa enviar no whatsapp para a esperança depois.',
      'vamos de maneira zelosa responder a rosa depois.',
      'irei com muito zelo retornar mensagem pra marco depois.',
      'irá de forma zelosa digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira zelosa compartilhar com a rosa depois.',
      'vai com muito zelo chamar no whatsapp a rosa depois.',
      'iria de forma zelosa digitar no whatsapp a clara depois.',
      'vou de maneira zelosa falar com a clara depois.',
      'vamos com muito zelo conversar com a rosa depois.',
      'irá de forma zelosa ligar para a esperança depois.',
      'vai de maneira zelosa perguntar para a clara depois.',
      'iria com muito zelo perguntar pela clara depois.',
      'irão de forma zelosa procurar pelo marco depois.',
      'vai de maneira zelosa encontrar a rosa depois.',
      'vou com muito zelo conhecer a esperança depois.',
      'vamos de forma zelosa atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira zelosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito zelo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma zelosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria de maneira zelosa transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com muito zelo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai de forma zelosa digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-63 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira afincada escrever para a clara depois.',
      'vai com muito afinco mandar mensagem pra rosa depois.',
      'irão de forma afincada enviar no whatsapp para a esperança depois.',
      'vamos com grande afinco responder a rosa depois.',
      'irei com bastante afinco retornar mensagem pra marco depois.',
      'irá com todo o afinco digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira afincada compartilhar com a rosa depois.',
      'vai com muito afinco chamar no whatsapp a rosa depois.',
      'iria de forma afincada digitar no whatsapp a clara depois.',
      'vou com grande afinco falar com a clara depois.',
      'vamos com bastante afinco conversar com a rosa depois.',
      'irá com todo o afinco ligar para a esperança depois.',
      'vai de maneira afincada perguntar para a clara depois.',
      'iria com muito afinco perguntar pela clara depois.',
      'irão de forma afincada procurar pelo marco depois.',
      'vai com grande afinco encontrar a rosa depois.',
      'vou com bastante afinco conhecer a esperança depois.',
      'vamos com todo o afinco atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira afincada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito afinco mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma afincada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande afinco transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante afinco responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o afinco digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-64 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira devotada escrever para a clara depois.',
      'vai com muita devoção mandar mensagem pra rosa depois.',
      'irão de forma devotada enviar no whatsapp para a esperança depois.',
      'vamos com grande devoção responder a rosa depois.',
      'irei com bastante devoção retornar mensagem pra marco depois.',
      'irá com toda a devoção digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira devotada compartilhar com a rosa depois.',
      'vai com muita devoção chamar no whatsapp a rosa depois.',
      'iria de forma devotada digitar no whatsapp a clara depois.',
      'vou com grande devoção falar com a clara depois.',
      'vamos com bastante devoção conversar com a rosa depois.',
      'irá com toda a devoção ligar para a esperança depois.',
      'vai de maneira devotada perguntar para a clara depois.',
      'iria com muita devoção perguntar pela clara depois.',
      'irão de forma devotada procurar pelo marco depois.',
      'vai com grande devoção encontrar a rosa depois.',
      'vou com bastante devoção conhecer a esperança depois.',
      'vamos com toda a devoção atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira devotada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita devoção mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma devotada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande devoção transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante devoção responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a devoção digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-65 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira fervorosa escrever para a clara depois.',
      'vai com muito fervor mandar mensagem pra rosa depois.',
      'irão de forma fervorosa enviar no whatsapp para a esperança depois.',
      'vamos com grande fervor responder a rosa depois.',
      'irei com bastante fervor retornar mensagem pra marco depois.',
      'irá com todo o fervor digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira fervorosa compartilhar com a rosa depois.',
      'vai com muito fervor chamar no whatsapp a rosa depois.',
      'iria de forma fervorosa digitar no whatsapp a clara depois.',
      'vou com grande fervor falar com a clara depois.',
      'vamos com bastante fervor conversar com a rosa depois.',
      'irá com todo o fervor ligar para a esperança depois.',
      'vai de maneira fervorosa perguntar para a clara depois.',
      'iria com muito fervor perguntar pela clara depois.',
      'irão de forma fervorosa procurar pelo marco depois.',
      'vai com grande fervor encontrar a rosa depois.',
      'vou com bastante fervor conhecer a esperança depois.',
      'vamos com todo o fervor atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira fervorosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito fervor mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma fervorosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande fervor transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante fervor responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o fervor digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-66 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira entusiasmada escrever para a clara depois.',
      'vai com muito entusiasmo mandar mensagem pra rosa depois.',
      'irão de forma entusiasmada enviar no whatsapp para a esperança depois.',
      'vamos com grande entusiasmo responder a rosa depois.',
      'irei com bastante entusiasmo retornar mensagem pra marco depois.',
      'irá com todo o entusiasmo digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira entusiasmada compartilhar com a rosa depois.',
      'vai com muito entusiasmo chamar no whatsapp a rosa depois.',
      'iria de forma entusiasmada digitar no whatsapp a clara depois.',
      'vou com grande entusiasmo falar com a clara depois.',
      'vamos com bastante entusiasmo conversar com a rosa depois.',
      'irá com todo o entusiasmo ligar para a esperança depois.',
      'vai de maneira entusiasmada perguntar para a clara depois.',
      'iria com muito entusiasmo perguntar pela clara depois.',
      'irão de forma entusiasmada procurar pelo marco depois.',
      'vai com grande entusiasmo encontrar a rosa depois.',
      'vou com bastante entusiasmo conhecer a esperança depois.',
      'vamos com todo o entusiasmo atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira entusiasmada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito entusiasmo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma entusiasmada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande entusiasmo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante entusiasmo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o entusiasmo digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-67 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira animada escrever para a clara depois.',
      'vai com muito ânimo mandar mensagem pra rosa depois.',
      'irão de forma animada enviar no whatsapp para a esperança depois.',
      'vamos com grande ânimo responder a rosa depois.',
      'irei com bastante ânimo retornar mensagem pra marco depois.',
      'irá com todo o ânimo digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira animada compartilhar com a rosa depois.',
      'vai com muito ânimo chamar no whatsapp a rosa depois.',
      'iria de forma animada digitar no whatsapp a clara depois.',
      'vou com grande ânimo falar com a clara depois.',
      'vamos com bastante ânimo conversar com a rosa depois.',
      'irá com todo o ânimo ligar para a esperança depois.',
      'vai de maneira animada perguntar para a clara depois.',
      'iria com muito ânimo perguntar pela clara depois.',
      'irão de forma animada procurar pelo marco depois.',
      'vai com grande ânimo encontrar a rosa depois.',
      'vou com bastante ânimo conhecer a esperança depois.',
      'vamos com todo o ânimo atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira animada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito ânimo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma animada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande ânimo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante ânimo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o ânimo digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-68 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira vigorosa escrever para a clara depois.',
      'vai com muito vigor mandar mensagem pra rosa depois.',
      'irão de forma vigorosa enviar no whatsapp para a esperança depois.',
      'vamos com grande vigor responder a rosa depois.',
      'irei com bastante vigor retornar mensagem pra marco depois.',
      'irá com todo o vigor digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira vigorosa compartilhar com a rosa depois.',
      'vai com muito vigor chamar no whatsapp a rosa depois.',
      'iria de forma vigorosa digitar no whatsapp a clara depois.',
      'vou com grande vigor falar com a clara depois.',
      'vamos com bastante vigor conversar com a rosa depois.',
      'irá com todo o vigor ligar para a esperança depois.',
      'vai de maneira vigorosa perguntar para a clara depois.',
      'iria com muito vigor perguntar pela clara depois.',
      'irão de forma vigorosa procurar pelo marco depois.',
      'vai com grande vigor encontrar a rosa depois.',
      'vou com bastante vigor conhecer a esperança depois.',
      'vamos com todo o vigor atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira vigorosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito vigor mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma vigorosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande vigor transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante vigor responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o vigor digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-69 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira aguerrida escrever para a clara depois.',
      'vai com muita garra mandar mensagem pra rosa depois.',
      'irão de forma aguerrida enviar no whatsapp para a esperança depois.',
      'vamos com grande garra responder a rosa depois.',
      'irei com bastante garra retornar mensagem pra marco depois.',
      'irá com toda a garra digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira aguerrida compartilhar com a rosa depois.',
      'vai com muita garra chamar no whatsapp a rosa depois.',
      'iria de forma aguerrida digitar no whatsapp a clara depois.',
      'vou com grande garra falar com a clara depois.',
      'vamos com bastante garra conversar com a rosa depois.',
      'irá com toda a garra ligar para a esperança depois.',
      'vai de maneira aguerrida perguntar para a clara depois.',
      'iria com muita garra perguntar pela clara depois.',
      'irão de forma aguerrida procurar pelo marco depois.',
      'vai com grande garra encontrar a rosa depois.',
      'vou com bastante garra conhecer a esperança depois.',
      'vamos com toda a garra atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira aguerrida escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita garra mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma aguerrida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande garra transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante garra responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a garra digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-70 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira brava escrever para a clara depois.',
      'vai com muita bravura mandar mensagem pra rosa depois.',
      'irão de forma brava enviar no whatsapp para a esperança depois.',
      'vamos com grande bravura responder a rosa depois.',
      'irei com bastante bravura retornar mensagem pra marco depois.',
      'irá com toda a bravura digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira brava compartilhar com a rosa depois.',
      'vai com muita bravura chamar no whatsapp a rosa depois.',
      'iria de forma brava digitar no whatsapp a clara depois.',
      'vou com grande bravura falar com a clara depois.',
      'vamos com bastante bravura conversar com a rosa depois.',
      'irá com toda a bravura ligar para a esperança depois.',
      'vai de maneira brava perguntar para a clara depois.',
      'iria com muita bravura perguntar pela clara depois.',
      'irão de forma brava procurar pelo marco depois.',
      'vai com grande bravura encontrar a rosa depois.',
      'vou com bastante bravura conhecer a esperança depois.',
      'vamos com toda a bravura atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira brava escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita bravura mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma brava enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande bravura transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante bravura responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a bravura digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-71 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira corajosa escrever para a clara depois.',
      'vai com muita coragem mandar mensagem pra rosa depois.',
      'irão de forma corajosa enviar no whatsapp para a esperança depois.',
      'vamos com grande coragem responder a rosa depois.',
      'irei com bastante coragem retornar mensagem pra marco depois.',
      'irá com toda a coragem digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira corajosa compartilhar com a rosa depois.',
      'vai com muita coragem chamar no whatsapp a rosa depois.',
      'iria de forma corajosa digitar no whatsapp a clara depois.',
      'vou com grande coragem falar com a clara depois.',
      'vamos com bastante coragem conversar com a rosa depois.',
      'irá com toda a coragem ligar para a esperança depois.',
      'vai de maneira corajosa perguntar para a clara depois.',
      'iria com muita coragem perguntar pela clara depois.',
      'irão de forma corajosa procurar pelo marco depois.',
      'vai com grande coragem encontrar a rosa depois.',
      'vou com bastante coragem conhecer a esperança depois.',
      'vamos com toda a coragem atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira corajosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita coragem mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma corajosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande coragem transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante coragem responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a coragem digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-72 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira ousada escrever para a clara depois.',
      'vai com muita ousadia mandar mensagem pra rosa depois.',
      'irão de forma ousada enviar no whatsapp para a esperança depois.',
      'vamos com grande ousadia responder a rosa depois.',
      'irei com bastante ousadia retornar mensagem pra marco depois.',
      'irá com toda a ousadia digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira ousada compartilhar com a rosa depois.',
      'vai com muita ousadia chamar no whatsapp a rosa depois.',
      'iria de forma ousada digitar no whatsapp a clara depois.',
      'vou com grande ousadia falar com a clara depois.',
      'vamos com bastante ousadia conversar com a rosa depois.',
      'irá com toda a ousadia ligar para a esperança depois.',
      'vai de maneira ousada perguntar para a clara depois.',
      'iria com muita ousadia perguntar pela clara depois.',
      'irão de forma ousada procurar pelo marco depois.',
      'vai com grande ousadia encontrar a rosa depois.',
      'vou com bastante ousadia conhecer a esperança depois.',
      'vamos com toda a ousadia atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira ousada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita ousadia mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma ousada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande ousadia transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante ousadia responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a ousadia digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-73 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira audaciosa escrever para a clara depois.',
      'vai com muita audácia mandar mensagem pra rosa depois.',
      'irão de forma audaciosa enviar no whatsapp para a esperança depois.',
      'vamos com grande audácia responder a rosa depois.',
      'irei com bastante audácia retornar mensagem pra marco depois.',
      'irá com toda a audácia digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira audaciosa compartilhar com a rosa depois.',
      'vai com muita audácia chamar no whatsapp a rosa depois.',
      'iria de forma audaciosa digitar no whatsapp a clara depois.',
      'vou com grande audácia falar com a clara depois.',
      'vamos com bastante audácia conversar com a rosa depois.',
      'irá com toda a audácia ligar para a esperança depois.',
      'vai de maneira audaciosa perguntar para a clara depois.',
      'iria com muita audácia perguntar pela clara depois.',
      'irão de forma audaciosa procurar pelo marco depois.',
      'vai com grande audácia encontrar a rosa depois.',
      'vou com bastante audácia conhecer a esperança depois.',
      'vamos com toda a audácia atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira audaciosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita audácia mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma audaciosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande audácia transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante audácia responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a audácia digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-74 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira intrépida escrever para a clara depois.',
      'vai com muita intrepidez mandar mensagem pra rosa depois.',
      'irão de forma intrépida enviar no whatsapp para a esperança depois.',
      'vamos com grande intrepidez responder a rosa depois.',
      'irei com bastante intrepidez retornar mensagem pra marco depois.',
      'irá com toda a intrepidez digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira intrépida compartilhar com a rosa depois.',
      'vai com muita intrepidez chamar no whatsapp a rosa depois.',
      'iria de forma intrépida digitar no whatsapp a clara depois.',
      'vou com grande intrepidez falar com a clara depois.',
      'vamos com bastante intrepidez conversar com a rosa depois.',
      'irá com toda a intrepidez ligar para a esperança depois.',
      'vai de maneira intrépida perguntar para a clara depois.',
      'iria com muita intrepidez perguntar pela clara depois.',
      'irão de forma intrépida procurar pelo marco depois.',
      'vai com grande intrepidez encontrar a rosa depois.',
      'vou com bastante intrepidez conhecer a esperança depois.',
      'vamos com toda a intrepidez atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira intrépida escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita intrepidez mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma intrépida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande intrepidez transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante intrepidez responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a intrepidez digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-75 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira destemida escrever para a clara depois.',
      'vai com muito destemor mandar mensagem pra rosa depois.',
      'irão de forma destemida enviar no whatsapp para a esperança depois.',
      'vamos com grande destemor responder a rosa depois.',
      'irei com bastante destemor retornar mensagem pra marco depois.',
      'irá com todo o destemor digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira destemida compartilhar com a rosa depois.',
      'vai com muito destemor chamar no whatsapp a rosa depois.',
      'iria de forma destemida digitar no whatsapp a clara depois.',
      'vou com grande destemor falar com a clara depois.',
      'vamos com bastante destemor conversar com a rosa depois.',
      'irá com todo o destemor ligar para a esperança depois.',
      'vai de maneira destemida perguntar para a clara depois.',
      'iria com muito destemor perguntar pela clara depois.',
      'irão de forma destemida procurar pelo marco depois.',
      'vai com grande destemor encontrar a rosa depois.',
      'vou com bastante destemor conhecer a esperança depois.',
      'vamos com todo o destemor atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira destemida escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito destemor mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma destemida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande destemor transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante destemor responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o destemor digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-76 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira firme escrever para a clara depois.',
      'vai com muita firmeza mandar mensagem pra rosa depois.',
      'irão de forma firme enviar no whatsapp para a esperança depois.',
      'vamos com grande firmeza responder a rosa depois.',
      'irei com bastante firmeza retornar mensagem pra marco depois.',
      'irá com toda a firmeza digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira firme compartilhar com a rosa depois.',
      'vai com muita firmeza chamar no whatsapp a rosa depois.',
      'iria de forma firme digitar no whatsapp a clara depois.',
      'vou com grande firmeza falar com a clara depois.',
      'vamos com bastante firmeza conversar com a rosa depois.',
      'irá com toda a firmeza ligar para a esperança depois.',
      'vai de maneira firme perguntar para a clara depois.',
      'iria com muita firmeza perguntar pela clara depois.',
      'irão de forma firme procurar pelo marco depois.',
      'vai com grande firmeza encontrar a rosa depois.',
      'vou com bastante firmeza conhecer a esperança depois.',
      'vamos com toda a firmeza atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira firme escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita firmeza mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma firme enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande firmeza transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante firmeza responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a firmeza digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-77 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira constante escrever para a clara depois.',
      'vai com muita constância mandar mensagem pra rosa depois.',
      'irão de forma constante enviar no whatsapp para a esperança depois.',
      'vamos com grande constância responder a rosa depois.',
      'irei com bastante constância retornar mensagem pra marco depois.',
      'irá com toda a constância digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira constante compartilhar com a rosa depois.',
      'vai com muita constância chamar no whatsapp a rosa depois.',
      'iria de forma constante digitar no whatsapp a clara depois.',
      'vou com grande constância falar com a clara depois.',
      'vamos com bastante constância conversar com a rosa depois.',
      'irá com toda a constância ligar para a esperança depois.',
      'vai de maneira constante perguntar para a clara depois.',
      'iria com muita constância perguntar pela clara depois.',
      'irão de forma constante procurar pelo marco depois.',
      'vai com grande constância encontrar a rosa depois.',
      'vou com bastante constância conhecer a esperança depois.',
      'vamos com toda a constância atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira constante escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita constância mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma constante enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande constância transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante constância responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a constância digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-78 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira perseverante escrever para a clara depois.',
      'vai com muita perseverança mandar mensagem pra rosa depois.',
      'irão de forma perseverante enviar no whatsapp para a esperança depois.',
      'vamos com grande perseverança responder a rosa depois.',
      'irei com bastante perseverança retornar mensagem pra marco depois.',
      'irá com toda a perseverança digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira perseverante compartilhar com a rosa depois.',
      'vai com muita perseverança chamar no whatsapp a rosa depois.',
      'iria de forma perseverante digitar no whatsapp a clara depois.',
      'vou com grande perseverança falar com a clara depois.',
      'vamos com bastante perseverança conversar com a rosa depois.',
      'irá com toda a perseverança ligar para a esperança depois.',
      'vai de maneira perseverante perguntar para a clara depois.',
      'iria com muita perseverança perguntar pela clara depois.',
      'irão de forma perseverante procurar pelo marco depois.',
      'vai com grande perseverança encontrar a rosa depois.',
      'vou com bastante perseverança conhecer a esperança depois.',
      'vamos com toda a perseverança atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira perseverante escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita perseverança mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma perseverante enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande perseverança transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante perseverança responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a perseverança digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-79 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira tenaz escrever para a clara depois.',
      'vai com muita tenacidade mandar mensagem pra rosa depois.',
      'irão de forma tenaz enviar no whatsapp para a esperança depois.',
      'vamos com grande tenacidade responder a rosa depois.',
      'irei com bastante tenacidade retornar mensagem pra marco depois.',
      'irá com toda a tenacidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira tenaz compartilhar com a rosa depois.',
      'vai com muita tenacidade chamar no whatsapp a rosa depois.',
      'iria de forma tenaz digitar no whatsapp a clara depois.',
      'vou com grande tenacidade falar com a clara depois.',
      'vamos com bastante tenacidade conversar com a rosa depois.',
      'irá com toda a tenacidade ligar para a esperança depois.',
      'vai de maneira tenaz perguntar para a clara depois.',
      'iria com muita tenacidade perguntar pela clara depois.',
      'irão de forma tenaz procurar pelo marco depois.',
      'vai com grande tenacidade encontrar a rosa depois.',
      'vou com bastante tenacidade conhecer a esperança depois.',
      'vamos com toda a tenacidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira tenaz escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita tenacidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma tenaz enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande tenacidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante tenacidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a tenacidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-80 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira resoluta escrever para a clara depois.',
      'vai com muita resolução mandar mensagem pra rosa depois.',
      'irão de forma resoluta enviar no whatsapp para a esperança depois.',
      'vamos com grande resolução responder a rosa depois.',
      'irei com bastante resolução retornar mensagem pra marco depois.',
      'irá com toda a resolução digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira resoluta compartilhar com a rosa depois.',
      'vai com muita resolução chamar no whatsapp a rosa depois.',
      'iria de forma resoluta digitar no whatsapp a clara depois.',
      'vou com grande resolução falar com a clara depois.',
      'vamos com bastante resolução conversar com a rosa depois.',
      'irá com toda a resolução ligar para a esperança depois.',
      'vai de maneira resoluta perguntar para a clara depois.',
      'iria com muita resolução perguntar pela clara depois.',
      'irão de forma resoluta procurar pelo marco depois.',
      'vai com grande resolução encontrar a rosa depois.',
      'vou com bastante resolução conhecer a esperança depois.',
      'vamos com toda a resolução atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira resoluta escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita resolução mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma resoluta enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande resolução transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante resolução responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a resolução digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-81 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira determinada escrever para a clara depois.',
      'vai com muita determinação mandar mensagem pra rosa depois.',
      'irão de forma determinada enviar no whatsapp para a esperança depois.',
      'vamos com grande determinação responder a rosa depois.',
      'irei com bastante determinação retornar mensagem pra marco depois.',
      'irá com toda a determinação digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira determinada compartilhar com a rosa depois.',
      'vai com muita determinação chamar no whatsapp a rosa depois.',
      'iria de forma determinada digitar no whatsapp a clara depois.',
      'vou com grande determinação falar com a clara depois.',
      'vamos com bastante determinação conversar com a rosa depois.',
      'irá com toda a determinação ligar para a esperança depois.',
      'vai de maneira determinada perguntar para a clara depois.',
      'iria com muita determinação perguntar pela clara depois.',
      'irão de forma determinada procurar pelo marco depois.',
      'vai com grande determinação encontrar a rosa depois.',
      'vou com bastante determinação conhecer a esperança depois.',
      'vamos com toda a determinação atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira determinada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita determinação mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma determinada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande determinação transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante determinação responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a determinação digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-82 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira empenhada escrever para a clara depois.',
      'vai com muito empenho mandar mensagem pra rosa depois.',
      'irão de forma empenhada enviar no whatsapp para a esperança depois.',
      'vamos com grande empenho responder a rosa depois.',
      'irei com bastante empenho retornar mensagem pra marco depois.',
      'irá com todo o empenho digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira empenhada compartilhar com a rosa depois.',
      'vai com muito empenho chamar no whatsapp a rosa depois.',
      'iria de forma empenhada digitar no whatsapp a clara depois.',
      'vou com grande empenho falar com a clara depois.',
      'vamos com bastante empenho conversar com a rosa depois.',
      'irá com todo o empenho ligar para a esperança depois.',
      'vai de maneira empenhada perguntar para a clara depois.',
      'iria com muito empenho perguntar pela clara depois.',
      'irão de forma empenhada procurar pelo marco depois.',
      'vai com grande empenho encontrar a rosa depois.',
      'vou com bastante empenho conhecer a esperança depois.',
      'vamos com todo o empenho atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira empenhada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito empenho mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma empenhada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande empenho transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante empenho responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o empenho digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-83 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira esforçada escrever para a clara depois.',
      'vai com muito esforço mandar mensagem pra rosa depois.',
      'irão de forma esforçada enviar no whatsapp para a esperança depois.',
      'vamos com grande esforço responder a rosa depois.',
      'irei com bastante esforço retornar mensagem pra marco depois.',
      'irá com todo o esforço digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira esforçada compartilhar com a rosa depois.',
      'vai com muito esforço chamar no whatsapp a rosa depois.',
      'iria de forma esforçada digitar no whatsapp a clara depois.',
      'vou com grande esforço falar com a clara depois.',
      'vamos com bastante esforço conversar com a rosa depois.',
      'irá com todo o esforço ligar para a esperança depois.',
      'vai de maneira esforçada perguntar para a clara depois.',
      'iria com muito esforço perguntar pela clara depois.',
      'irão de forma esforçada procurar pelo marco depois.',
      'vai com grande esforço encontrar a rosa depois.',
      'vou com bastante esforço conhecer a esperança depois.',
      'vamos com todo o esforço atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira esforçada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito esforço mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma esforçada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande esforço transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante esforço responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o esforço digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-84 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira apurada escrever para a clara depois.',
      'vai com muito apuro mandar mensagem pra rosa depois.',
      'irão de forma apurada enviar no whatsapp para a esperança depois.',
      'vamos com grande apuro responder a rosa depois.',
      'irei com bastante apuro retornar mensagem pra marco depois.',
      'irá com todo o apuro digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira apurada compartilhar com a rosa depois.',
      'vai com muito apuro chamar no whatsapp a rosa depois.',
      'iria de forma apurada digitar no whatsapp a clara depois.',
      'vou com grande apuro falar com a clara depois.',
      'vamos com bastante apuro conversar com a rosa depois.',
      'irá com todo o apuro ligar para a esperança depois.',
      'vai de maneira apurada perguntar para a clara depois.',
      'iria com muito apuro perguntar pela clara depois.',
      'irão de forma apurada procurar pelo marco depois.',
      'vai com grande apuro encontrar a rosa depois.',
      'vou com bastante apuro conhecer a esperança depois.',
      'vamos com todo o apuro atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira apurada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito apuro mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma apurada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande apuro transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante apuro responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o apuro digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-85 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira requintada escrever para a clara depois.',
      'vai com muito requinte mandar mensagem pra rosa depois.',
      'irão de forma requintada enviar no whatsapp para a esperança depois.',
      'vamos com grande requinte responder a rosa depois.',
      'irei com bastante requinte retornar mensagem pra marco depois.',
      'irá com todo o requinte digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira requintada compartilhar com a rosa depois.',
      'vai com muito requinte chamar no whatsapp a rosa depois.',
      'iria de forma requintada digitar no whatsapp a clara depois.',
      'vou com grande requinte falar com a clara depois.',
      'vamos com bastante requinte conversar com a rosa depois.',
      'irá com todo o requinte ligar para a esperança depois.',
      'vai de maneira requintada perguntar para a clara depois.',
      'iria com muito requinte perguntar pela clara depois.',
      'irão de forma requintada procurar pelo marco depois.',
      'vai com grande requinte encontrar a rosa depois.',
      'vou com bastante requinte conhecer a esperança depois.',
      'vamos com todo o requinte atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira requintada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito requinte mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma requintada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande requinte transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante requinte responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o requinte digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-86 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira fina escrever para a clara depois.',
      'vai com muita fineza mandar mensagem pra rosa depois.',
      'irão de forma fina enviar no whatsapp para a esperança depois.',
      'vamos com grande fineza responder a rosa depois.',
      'irei com bastante fineza retornar mensagem pra marco depois.',
      'irá com toda a fineza digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira fina compartilhar com a rosa depois.',
      'vai com muita fineza chamar no whatsapp a rosa depois.',
      'iria de forma fina digitar no whatsapp a clara depois.',
      'vou com grande fineza falar com a clara depois.',
      'vamos com bastante fineza conversar com a rosa depois.',
      'irá com toda a fineza ligar para a esperança depois.',
      'vai de maneira fina perguntar para a clara depois.',
      'iria com muita fineza perguntar pela clara depois.',
      'irão de forma fina procurar pelo marco depois.',
      'vai com grande fineza encontrar a rosa depois.',
      'vou com bastante fineza conhecer a esperança depois.',
      'vamos com toda a fineza atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira fina escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita fineza mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma fina enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande fineza transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante fineza responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a fineza digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-87 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira sutil escrever para a clara depois.',
      'vai com muita sutileza mandar mensagem pra rosa depois.',
      'irão de forma sutil enviar no whatsapp para a esperança depois.',
      'vamos com grande sutileza responder a rosa depois.',
      'irei com bastante sutileza retornar mensagem pra marco depois.',
      'irá com toda a sutileza digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira sutil compartilhar com a rosa depois.',
      'vai com muita sutileza chamar no whatsapp a rosa depois.',
      'iria de forma sutil digitar no whatsapp a clara depois.',
      'vou com grande sutileza falar com a clara depois.',
      'vamos com bastante sutileza conversar com a rosa depois.',
      'irá com toda a sutileza ligar para a esperança depois.',
      'vai de maneira sutil perguntar para a clara depois.',
      'iria com muita sutileza perguntar pela clara depois.',
      'irão de forma sutil procurar pelo marco depois.',
      'vai com grande sutileza encontrar a rosa depois.',
      'vou com bastante sutileza conhecer a esperança depois.',
      'vamos com toda a sutileza atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira sutil escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita sutileza mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma sutil enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande sutileza transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante sutileza responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a sutileza digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-88 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira elegante escrever para a clara depois.',
      'vai com muita elegância mandar mensagem pra rosa depois.',
      'irão de forma elegante enviar no whatsapp para a esperança depois.',
      'vamos com grande elegância responder a rosa depois.',
      'irei com bastante elegância retornar mensagem pra marco depois.',
      'irá com toda a elegância digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira elegante compartilhar com a rosa depois.',
      'vai com muita elegância chamar no whatsapp a rosa depois.',
      'iria de forma elegante digitar no whatsapp a clara depois.',
      'vou com grande elegância falar com a clara depois.',
      'vamos com bastante elegância conversar com a rosa depois.',
      'irá com toda a elegância ligar para a esperança depois.',
      'vai de maneira elegante perguntar para a clara depois.',
      'iria com muita elegância perguntar pela clara depois.',
      'irão de forma elegante procurar pelo marco depois.',
      'vai com grande elegância encontrar a rosa depois.',
      'vou com bastante elegância conhecer a esperança depois.',
      'vamos com toda a elegância atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira elegante escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita elegância mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma elegante enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande elegância transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante elegância responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a elegância digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-89 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira distinta escrever para a clara depois.',
      'vai com muita distinção mandar mensagem pra rosa depois.',
      'irão de forma distinta enviar no whatsapp para a esperança depois.',
      'vamos com grande distinção responder a rosa depois.',
      'irei com bastante distinção retornar mensagem pra marco depois.',
      'irá com toda a distinção digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira distinta compartilhar com a rosa depois.',
      'vai com muita distinção chamar no whatsapp a rosa depois.',
      'iria de forma distinta digitar no whatsapp a clara depois.',
      'vou com grande distinção falar com a clara depois.',
      'vamos com bastante distinção conversar com a rosa depois.',
      'irá com toda a distinção ligar para a esperança depois.',
      'vai de maneira distinta perguntar para a clara depois.',
      'iria com muita distinção perguntar pela clara depois.',
      'irão de forma distinta procurar pelo marco depois.',
      'vai com grande distinção encontrar a rosa depois.',
      'vou com bastante distinção conhecer a esperança depois.',
      'vamos com toda a distinção atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira distinta escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita distinção mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma distinta enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande distinção transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante distinção responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a distinção digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-90 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira sofisticada escrever para a clara depois.',
      'vai com muita sofisticação mandar mensagem pra rosa depois.',
      'irão de forma sofisticada enviar no whatsapp para a esperança depois.',
      'vamos com grande sofisticação responder a rosa depois.',
      'irei com bastante sofisticação retornar mensagem pra marco depois.',
      'irá com toda a sofisticação digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira sofisticada compartilhar com a rosa depois.',
      'vai com muita sofisticação chamar no whatsapp a rosa depois.',
      'iria de forma sofisticada digitar no whatsapp a clara depois.',
      'vou com grande sofisticação falar com a clara depois.',
      'vamos com bastante sofisticação conversar com a rosa depois.',
      'irá com toda a sofisticação ligar para a esperança depois.',
      'vai de maneira sofisticada perguntar para a clara depois.',
      'iria com muita sofisticação perguntar pela clara depois.',
      'irão de forma sofisticada procurar pelo marco depois.',
      'vai com grande sofisticação encontrar a rosa depois.',
      'vou com bastante sofisticação conhecer a esperança depois.',
      'vamos com toda a sofisticação atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira sofisticada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita sofisticação mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma sofisticada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande sofisticação transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante sofisticação responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a sofisticação digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-91 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira refinada escrever para a clara depois.',
      'vai com muito refinamento mandar mensagem pra rosa depois.',
      'irão de forma refinada enviar no whatsapp para a esperança depois.',
      'vamos com grande refinamento responder a rosa depois.',
      'irei com bastante refinamento retornar mensagem pra marco depois.',
      'irá com todo o refinamento digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira refinada compartilhar com a rosa depois.',
      'vai com muito refinamento chamar no whatsapp a rosa depois.',
      'iria de forma refinada digitar no whatsapp a clara depois.',
      'vou com grande refinamento falar com a clara depois.',
      'vamos com bastante refinamento conversar com a rosa depois.',
      'irá com todo o refinamento ligar para a esperança depois.',
      'vai de maneira refinada perguntar para a clara depois.',
      'iria com muito refinamento perguntar pela clara depois.',
      'irão de forma refinada procurar pelo marco depois.',
      'vai com grande refinamento encontrar a rosa depois.',
      'vou com bastante refinamento conhecer a esperança depois.',
      'vamos com todo o refinamento atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira refinada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito refinamento mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma refinada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande refinamento transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante refinamento responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o refinamento digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-92 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira polida escrever para a clara depois.',
      'vai com muita polidez mandar mensagem pra rosa depois.',
      'irão de forma polida enviar no whatsapp para a esperança depois.',
      'vamos com grande polidez responder a rosa depois.',
      'irei com bastante polidez retornar mensagem pra marco depois.',
      'irá com toda a polidez digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira polida compartilhar com a rosa depois.',
      'vai com muita polidez chamar no whatsapp a rosa depois.',
      'iria de forma polida digitar no whatsapp a clara depois.',
      'vou com grande polidez falar com a clara depois.',
      'vamos com bastante polidez conversar com a rosa depois.',
      'irá com toda a polidez ligar para a esperança depois.',
      'vai de maneira polida perguntar para a clara depois.',
      'iria com muita polidez perguntar pela clara depois.',
      'irão de forma polida procurar pelo marco depois.',
      'vai com grande polidez encontrar a rosa depois.',
      'vou com bastante polidez conhecer a esperança depois.',
      'vamos com toda a polidez atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira polida escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita polidez mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma polida enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande polidez transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante polidez responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a polidez digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-93 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira urbana escrever para a clara depois.',
      'vai com muita urbanidade mandar mensagem pra rosa depois.',
      'irão de forma urbana enviar no whatsapp para a esperança depois.',
      'vamos com grande urbanidade responder a rosa depois.',
      'irei com bastante urbanidade retornar mensagem pra marco depois.',
      'irá com toda a urbanidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira urbana compartilhar com a rosa depois.',
      'vai com muita urbanidade chamar no whatsapp a rosa depois.',
      'iria de forma urbana digitar no whatsapp a clara depois.',
      'vou com grande urbanidade falar com a clara depois.',
      'vamos com bastante urbanidade conversar com a rosa depois.',
      'irá com toda a urbanidade ligar para a esperança depois.',
      'vai de maneira urbana perguntar para a clara depois.',
      'iria com muita urbanidade perguntar pela clara depois.',
      'irão de forma urbana procurar pelo marco depois.',
      'vai com grande urbanidade encontrar a rosa depois.',
      'vou com bastante urbanidade conhecer a esperança depois.',
      'vamos com toda a urbanidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira urbana escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita urbanidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma urbana enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande urbanidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante urbanidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a urbanidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-94 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira civilizada escrever para a clara depois.',
      'vai com muita civilidade mandar mensagem pra rosa depois.',
      'irão de forma civilizada enviar no whatsapp para a esperança depois.',
      'vamos com grande civilidade responder a rosa depois.',
      'irei com bastante civilidade retornar mensagem pra marco depois.',
      'irá com toda a civilidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira civilizada compartilhar com a rosa depois.',
      'vai com muita civilidade chamar no whatsapp a rosa depois.',
      'iria de forma civilizada digitar no whatsapp a clara depois.',
      'vou com grande civilidade falar com a clara depois.',
      'vamos com bastante civilidade conversar com a rosa depois.',
      'irá com toda a civilidade ligar para a esperança depois.',
      'vai de maneira civilizada perguntar para a clara depois.',
      'iria com muita civilidade perguntar pela clara depois.',
      'irão de forma civilizada procurar pelo marco depois.',
      'vai com grande civilidade encontrar a rosa depois.',
      'vou com bastante civilidade conhecer a esperança depois.',
      'vamos com toda a civilidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira civilizada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita civilidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma civilizada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande civilidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante civilidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a civilidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-95 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira graciosa escrever para a clara depois.',
      'vai com muita graciosidade mandar mensagem pra rosa depois.',
      'irão de forma graciosa enviar no whatsapp para a esperança depois.',
      'vamos com grande graciosidade responder a rosa depois.',
      'irei com bastante graciosidade retornar mensagem pra marco depois.',
      'irá com toda a graciosidade digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira graciosa compartilhar com a rosa depois.',
      'vai com muita graciosidade chamar no whatsapp a rosa depois.',
      'iria de forma graciosa digitar no whatsapp a clara depois.',
      'vou com grande graciosidade falar com a clara depois.',
      'vamos com bastante graciosidade conversar com a rosa depois.',
      'irá com toda a graciosidade ligar para a esperança depois.',
      'vai de maneira graciosa perguntar para a clara depois.',
      'iria com muita graciosidade perguntar pela clara depois.',
      'irão de forma graciosa procurar pelo marco depois.',
      'vai com grande graciosidade encontrar a rosa depois.',
      'vou com bastante graciosidade conhecer a esperança depois.',
      'vamos com toda a graciosidade atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira graciosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita graciosidade mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma graciosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande graciosidade transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante graciosidade responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a graciosidade digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-96 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira encantadora escrever para a clara depois.',
      'vai com muito encantamento mandar mensagem pra rosa depois.',
      'irão de forma encantadora enviar no whatsapp para a esperança depois.',
      'vamos com grande encantamento responder a rosa depois.',
      'irei com bastante encantamento retornar mensagem pra marco depois.',
      'irá com todo o encantamento digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira encantadora compartilhar com a rosa depois.',
      'vai com muito encantamento chamar no whatsapp a rosa depois.',
      'iria de forma encantadora digitar no whatsapp a clara depois.',
      'vou com grande encantamento falar com a clara depois.',
      'vamos com bastante encantamento conversar com a rosa depois.',
      'irá com todo o encantamento ligar para a esperança depois.',
      'vai de maneira encantadora perguntar para a clara depois.',
      'iria com muito encantamento perguntar pela clara depois.',
      'irão de forma encantadora procurar pelo marco depois.',
      'vai com grande encantamento encontrar a rosa depois.',
      'vou com bastante encantamento conhecer a esperança depois.',
      'vamos com todo o encantamento atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira encantadora escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito encantamento mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma encantadora enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande encantamento transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante encantamento responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o encantamento digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-97 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira carismática escrever para a clara depois.',
      'vai com muito carisma mandar mensagem pra rosa depois.',
      'irão de forma carismática enviar no whatsapp para a esperança depois.',
      'vamos com grande carisma responder a rosa depois.',
      'irei com bastante carisma retornar mensagem pra marco depois.',
      'irá com todo o carisma digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira carismática compartilhar com a rosa depois.',
      'vai com muito carisma chamar no whatsapp a rosa depois.',
      'iria de forma carismática digitar no whatsapp a clara depois.',
      'vou com grande carisma falar com a clara depois.',
      'vamos com bastante carisma conversar com a rosa depois.',
      'irá com todo o carisma ligar para a esperança depois.',
      'vai de maneira carismática perguntar para a clara depois.',
      'iria com muito carisma perguntar pela clara depois.',
      'irão de forma carismática procurar pelo marco depois.',
      'vai com grande carisma encontrar a rosa depois.',
      'vou com bastante carisma conhecer a esperança depois.',
      'vamos com todo o carisma atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira carismática escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito carisma mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma carismática enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande carisma transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante carisma responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o carisma digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-98 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira magnética escrever para a clara depois.',
      'vai com muito magnetismo mandar mensagem pra rosa depois.',
      'irão de forma magnética enviar no whatsapp para a esperança depois.',
      'vamos com grande magnetismo responder a rosa depois.',
      'irei com bastante magnetismo retornar mensagem pra marco depois.',
      'irá com todo o magnetismo digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira magnética compartilhar com a rosa depois.',
      'vai com muito magnetismo chamar no whatsapp a rosa depois.',
      'iria de forma magnética digitar no whatsapp a clara depois.',
      'vou com grande magnetismo falar com a clara depois.',
      'vamos com bastante magnetismo conversar com a rosa depois.',
      'irá com todo o magnetismo ligar para a esperança depois.',
      'vai de maneira magnética perguntar para a clara depois.',
      'iria com muito magnetismo perguntar pela clara depois.',
      'irão de forma magnética procurar pelo marco depois.',
      'vai com grande magnetismo encontrar a rosa depois.',
      'vou com bastante magnetismo conhecer a esperança depois.',
      'vamos com todo o magnetismo atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira magnética escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito magnetismo mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma magnética enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande magnetismo transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante magnetismo responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o magnetismo digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-99 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira fascinante escrever para a clara depois.',
      'vai com muito fascínio mandar mensagem pra rosa depois.',
      'irão de forma fascinante enviar no whatsapp para a esperança depois.',
      'vamos com grande fascínio responder a rosa depois.',
      'irei com bastante fascínio retornar mensagem pra marco depois.',
      'irá com todo o fascínio digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira fascinante compartilhar com a rosa depois.',
      'vai com muito fascínio chamar no whatsapp a rosa depois.',
      'iria de forma fascinante digitar no whatsapp a clara depois.',
      'vou com grande fascínio falar com a clara depois.',
      'vamos com bastante fascínio conversar com a rosa depois.',
      'irá com todo o fascínio ligar para a esperança depois.',
      'vai de maneira fascinante perguntar para a clara depois.',
      'iria com muito fascínio perguntar pela clara depois.',
      'irão de forma fascinante procurar pelo marco depois.',
      'vai com grande fascínio encontrar a rosa depois.',
      'vou com bastante fascínio conhecer a esperança depois.',
      'vamos com todo o fascínio atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira fascinante escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muito fascínio mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma fascinante enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande fascínio transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante fascínio responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com todo o fascínio digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-103 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira estimável escrever para a clara depois.',
      'vai com muita estima mandar mensagem pra rosa depois.',
      'irão de forma estimável enviar no whatsapp para a esperança depois.',
      'vamos com grande estima responder a rosa depois.',
      'irei com bastante estima retornar mensagem pra marco depois.',
      'irá com toda a estima digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira estimável compartilhar com a rosa depois.',
      'vai com muita estima chamar no whatsapp a rosa depois.',
      'iria de forma estimável digitar no whatsapp a clara depois.',
      'vou com grande estima falar com a clara depois.',
      'vamos com bastante estima conversar com a rosa depois.',
      'irá com toda a estima ligar para a esperança depois.',
      'vai de maneira estimável perguntar para a clara depois.',
      'iria com muita estima perguntar pela clara depois.',
      'irão de forma estimável procurar pelo marco depois.',
      'vai com grande estima encontrar a rosa depois.',
      'vou com bastante estima conhecer a esperança depois.',
      'vamos com toda a estima atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira estimável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita estima mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma estimável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande estima transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante estima responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a estima digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-104 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira considerada escrever para a clara depois.',
      'vai com muita consideração mandar mensagem pra rosa depois.',
      'irão de forma considerada enviar no whatsapp para a esperança depois.',
      'vamos com grande consideração responder a rosa depois.',
      'irei com bastante consideração retornar mensagem pra marco depois.',
      'irá com toda a consideração digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira considerada compartilhar com a rosa depois.',
      'vai com muita consideração chamar no whatsapp a rosa depois.',
      'iria de forma considerada digitar no whatsapp a clara depois.',
      'vou com grande consideração falar com a clara depois.',
      'vamos com bastante consideração conversar com a rosa depois.',
      'irá com toda a consideração ligar para a esperança depois.',
      'vai de maneira considerada perguntar para a clara depois.',
      'iria com muita consideração perguntar pela clara depois.',
      'irão de forma considerada procurar pelo marco depois.',
      'vai com grande consideração encontrar a rosa depois.',
      'vou com bastante consideração conhecer a esperança depois.',
      'vamos com toda a consideração atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira considerada escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita consideração mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma considerada enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande consideração transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante consideração responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a consideração digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-106 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira honrosa escrever para a clara depois.',
      'vai com muita honra mandar mensagem pra rosa depois.',
      'irão de forma honrosa enviar no whatsapp para a esperança depois.',
      'vamos com grande honra responder a rosa depois.',
      'irei com bastante honra retornar mensagem pra marco depois.',
      'irá com toda a honra digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira honrosa compartilhar com a rosa depois.',
      'vai com muita honra chamar no whatsapp a rosa depois.',
      'iria de forma honrosa digitar no whatsapp a clara depois.',
      'vou com grande honra falar com a clara depois.',
      'vamos com bastante honra conversar com a rosa depois.',
      'irá com toda a honra ligar para a esperança depois.',
      'vai de maneira honrosa perguntar para a clara depois.',
      'iria com muita honra perguntar pela clara depois.',
      'irão de forma honrosa procurar pelo marco depois.',
      'vai com grande honra encontrar a rosa depois.',
      'vou com bastante honra conhecer a esperança depois.',
      'vamos com toda a honra atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira honrosa escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita honra mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma honrosa enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande honra transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante honra responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a honra digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-105 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira deferente escrever para a clara depois.',
      'vai com muita deferência mandar mensagem pra rosa depois.',
      'irão de forma deferente enviar no whatsapp para a esperança depois.',
      'vamos com grande deferência responder a rosa depois.',
      'irei com bastante deferência retornar mensagem pra marco depois.',
      'irá com toda a deferência digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira deferente compartilhar com a rosa depois.',
      'vai com muita deferência chamar no whatsapp a rosa depois.',
      'iria de forma deferente digitar no whatsapp a clara depois.',
      'vou com grande deferência falar com a clara depois.',
      'vamos com bastante deferência conversar com a rosa depois.',
      'irá com toda a deferência ligar para a esperança depois.',
      'vai de maneira deferente perguntar para a clara depois.',
      'iria com muita deferência perguntar pela clara depois.',
      'irão de forma deferente procurar pelo marco depois.',
      'vai com grande deferência encontrar a rosa depois.',
      'vou com bastante deferência conhecer a esperança depois.',
      'vamos com toda a deferência atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira deferente escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita deferência mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma deferente enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande deferência transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante deferência responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a deferência digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-102 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira venerável escrever para a clara depois.',
      'vai com muita veneração mandar mensagem pra rosa depois.',
      'irão de forma venerável enviar no whatsapp para a esperança depois.',
      'vamos com grande veneração responder a rosa depois.',
      'irei com bastante veneração retornar mensagem pra marco depois.',
      'irá com toda a veneração digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira venerável compartilhar com a rosa depois.',
      'vai com muita veneração chamar no whatsapp a rosa depois.',
      'iria de forma venerável digitar no whatsapp a clara depois.',
      'vou com grande veneração falar com a clara depois.',
      'vamos com bastante veneração conversar com a rosa depois.',
      'irá com toda a veneração ligar para a esperança depois.',
      'vai de maneira venerável perguntar para a clara depois.',
      'iria com muita veneração perguntar pela clara depois.',
      'irão de forma venerável procurar pelo marco depois.',
      'vai com grande veneração encontrar a rosa depois.',
      'vou com bastante veneração conhecer a esperança depois.',
      'vamos com toda a veneração atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira venerável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita veneração mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma venerável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande veneração transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante veneração responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a veneração digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-101 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira reverente escrever para a clara depois.',
      'vai com muita reverência mandar mensagem pra rosa depois.',
      'irão de forma reverente enviar no whatsapp para a esperança depois.',
      'vamos com grande reverência responder a rosa depois.',
      'irei com bastante reverência retornar mensagem pra marco depois.',
      'irá com toda a reverência digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira reverente compartilhar com a rosa depois.',
      'vai com muita reverência chamar no whatsapp a rosa depois.',
      'iria de forma reverente digitar no whatsapp a clara depois.',
      'vou com grande reverência falar com a clara depois.',
      'vamos com bastante reverência conversar com a rosa depois.',
      'irá com toda a reverência ligar para a esperança depois.',
      'vai de maneira reverente perguntar para a clara depois.',
      'iria com muita reverência perguntar pela clara depois.',
      'irão de forma reverente procurar pelo marco depois.',
      'vai com grande reverência encontrar a rosa depois.',
      'vou com bastante reverência conhecer a esperança depois.',
      'vamos com toda a reverência atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira reverente escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita reverência mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma reverente enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande reverência transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante reverência responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a reverência digitar a clara explicação depois.')).toContain('clara explicação');
  });
});

describe('DSP-H70-SENTIMENTO-PRENOME-LOCUCAO-100 — prenome ambíguo com locução ainda fora da lista', () => {
  it('redige prenome ambíguo destinatário com locução intercalada', () => {
    const frases = [
      'vou de maneira admirável escrever para a clara depois.',
      'vai com muita admiração mandar mensagem pra rosa depois.',
      'irão de forma admirável enviar no whatsapp para a esperança depois.',
      'vamos com grande admiração responder a rosa depois.',
      'irei com bastante admiração retornar mensagem pra marco depois.',
      'irá com toda a admiração digitar para a clara depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('redige prenome ambíguo em compartilhamento/whatsapp/interação com locução ainda fora', () => {
    const frases = [
      'vou de maneira admirável compartilhar com a rosa depois.',
      'vai com muita admiração chamar no whatsapp a rosa depois.',
      'iria de forma admirável digitar no whatsapp a clara depois.',
      'vou com grande admiração falar com a clara depois.',
      'vamos com bastante admiração conversar com a rosa depois.',
      'irá com toda a admiração ligar para a esperança depois.',
      'vai de maneira admirável perguntar para a clara depois.',
      'iria com muita admiração perguntar pela clara depois.',
      'irão de forma admirável procurar pelo marco depois.',
      'vai com grande admiração encontrar a rosa depois.',
      'vou com bastante admiração conhecer a esperança depois.',
      'vamos com toda a admiração atender o marco depois.',
    ];
    for (const frase of frases) {
      expect(redactBasicPii(frase), frase).toContain('[nome removido]');
    }
  });

  it('falso positivo: comum/abstrato com locução ainda fora segue preservado', () => {
    expect(redactBasicPii('vou de maneira admirável escrever para a loja depois.')).toContain('loja');
    expect(redactBasicPii('vai com muita admiração mandar para a equipe depois.')).toContain('equipe');
    expect(redactBasicPii('irão de forma admirável enviar sobre a vitória do time depois.')).toContain('vitória');
    expect(redactBasicPii('iria com grande admiração transmitir sobre o marco legal depois.')).toContain('marco legal');
    expect(redactBasicPii('vou com bastante admiração responder a explicação clara depois.')).toContain('clara');
    expect(redactBasicPii('vai com toda a admiração digitar a clara explicação depois.')).toContain('clara explicação');
  });
});
