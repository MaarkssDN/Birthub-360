// 75 Yara — léxico pt-BR: satisfação direta e negação (fixtures sintéticas).
import { describe, expect, it } from 'vitest';
import { analyzeCalibratedPtBrSentiment } from '../../src/lib/ai/nlp/sentiment.js';

describe('75 Yara — léxico de sentimento pt-BR', () => {
  it('reconhece satisfação direta antes fora do léxico', () => {
    expect(analyzeCalibratedPtBrSentiment('Achei ótimo o retorno da equipe.').sentiment).toBe(
      'POSITIVE',
    );
    expect(
      analyzeCalibratedPtBrSentiment('Gostei muito da proposta.').matchedColloquialisms,
    ).toContain('satisfacao_direta');
  });

  it('negação de satisfação sobrepõe o marcador positivo embutido', () => {
    const result = analyzeCalibratedPtBrSentiment('Não gostei nada da proposta recebida.');
    expect(result.sentiment).toBe('NEGATIVE');
    expect(result.matchedColloquialisms).toContain('negacao_insatisfacao');
    expect(analyzeCalibratedPtBrSentiment('Não foi ótimo o atendimento.').sentiment).toBe(
      'NEGATIVE',
    );
    expect(analyzeCalibratedPtBrSentiment('Não adorei a proposta recebida.').sentiment).toBe(
      'NEGATIVE',
    );
    const naoSatisfeito = analyzeCalibratedPtBrSentiment('Não estou satisfeito com o prazo.');
    expect(naoSatisfeito.sentiment).toBe('NEGATIVE');
    expect(naoSatisfeito.matchedColloquialisms).toContain('negacao_insatisfacao');
    expect(
      analyzeCalibratedPtBrSentiment('Não estou satisfeita com o atendimento.').sentiment,
    ).toBe('NEGATIVE');
  });

  it('insatisfeito não casa o marcador positivo satisfeito', () => {
    const result = analyzeCalibratedPtBrSentiment('Estou insatisfeito com o prazo.');
    expect(result.sentiment).toBe('NEGATIVE');
    expect(result.matchedColloquialisms).not.toContain('satisfacao_direta');
  });

  it('regressão: sarcasmo e operacional seguem como antes', () => {
    expect(
      analyzeCalibratedPtBrSentiment('O atendimento foi excelente, só que não!').sentiment,
    ).toBe('NEGATIVE');
    expect(analyzeCalibratedPtBrSentiment('Preciso agendar uma reunião na quinta.').sentiment).toBe(
      'NEUTRAL',
    );
  });

  it('dataset sintético rotulado fecha 10/10 após o lote', () => {
    const dataset: [string, string][] = [
      ['O atendimento foi excelente e muito bom.', 'POSITIVE'],
      ['Show de bola, problema resolvido.', 'POSITIVE'],
      ['Isso é um absurdo, um descaso total.', 'NEGATIVE'],
      ['Excelente, só que não, pura enrolação.', 'NEGATIVE'],
      ['Vou cancelar se ninguém retornar.', 'NEGATIVE'],
      ['Preciso agendar uma reunião na quinta.', 'NEUTRAL'],
      ['Não gostei nada da proposta recebida.', 'NEGATIVE'],
      ['Achei ótimo o retorno da equipe.', 'POSITIVE'],
      ['O serviço está horrível esta semana.', 'NEGATIVE'],
      ['Pode enviar o contrato para assinatura.', 'NEUTRAL'],
    ];
    for (const [text, expected] of dataset) {
      expect(analyzeCalibratedPtBrSentiment(text).sentiment, text).toBe(expected);
    }
  });
});

describe('FIX-SENTIMENTO-5 — intensidade por repetição com teto', () => {
  it('repetição pesa mais que ocorrência única, sem passar do teto', () => {
    const once = analyzeCalibratedPtBrSentiment('Achei excelente.');
    const thrice = analyzeCalibratedPtBrSentiment('Excelente, excelente, excelente!');
    const many = analyzeCalibratedPtBrSentiment('excelente '.repeat(10));
    expect(thrice.score).toBeGreaterThan(once.score);
    expect(many.score).toBe(thrice.score);
  });
});

describe('FIX-SENTIMENTO-9 — negação genérica de marcador', () => {
  it('elogio negado não pontua positivo', () => {
    expect(analyzeCalibratedPtBrSentiment('Não achei excelente o atendimento.').sentiment).not.toBe(
      'POSITIVE',
    );
  });

  it('risco negado não pontua negativo', () => {
    const result = analyzeCalibratedPtBrSentiment('Não vou cancelar, podem manter o plano.');
    expect(result.matchedColloquialisms).not.toContain('risco_churn');
    expect(result.sentiment).not.toBe('NEGATIVE');
  });

  it('padrão que embute negação segue valendo', () => {
    expect(analyzeCalibratedPtBrSentiment('Não gostei do serviço.').sentiment).toBe('NEGATIVE');
  });
});

describe('DSP-H70-SENTIMENTO-LEXICO-VOICE — marcadores básicos sem substring', () => {
  it('reconhece marcador básico positivo/negativo como palavra inteira', () => {
    expect(analyzeCalibratedPtBrSentiment('O atendimento foi bom.').sentiment).toBe('POSITIVE');
    expect(analyzeCalibratedPtBrSentiment('Foi ruim e demorou demais.').sentiment).toBe(
      'NEGATIVE',
    );
    expect(analyzeCalibratedPtBrSentiment('Está caro e difícil de pagar.').sentiment).toBe(
      'NEGATIVE',
    );
  });

  it('substring dentro de outra palavra não pontua (assim/bombom)', () => {
    expect(analyzeCalibratedPtBrSentiment('Assim que puder, me ligue.').sentiment).toBe(
      'NEUTRAL',
    );
    expect(analyzeCalibratedPtBrSentiment('Comprei um bombom na padaria.').sentiment).toBe(
      'NEUTRAL',
    );
    expect(analyzeCalibratedPtBrSentiment('Bom dia, preciso do boleto.').sentiment).toBe(
      'NEUTRAL',
    );
  });

  it('concordância isolada não é sentimento (sim/claro/ok)', () => {
    expect(analyzeCalibratedPtBrSentiment('Sim, claro, ok.').sentiment).toBe('NEUTRAL');
  });

  it('negação de marcador básico inverte o sentido', () => {
    expect(analyzeCalibratedPtBrSentiment('Não foi bom o atendimento.').sentiment).toBe(
      'NEGATIVE',
    );
    expect(analyzeCalibratedPtBrSentiment('Não achei bom o retorno.').sentiment).toBe('NEGATIVE');
    expect(analyzeCalibratedPtBrSentiment('Não é ruim, pode manter.').sentiment).not.toBe(
      'NEGATIVE',
    );
    expect(analyzeCalibratedPtBrSentiment('Não gostei do atendimento.').sentiment).toBe(
      'NEGATIVE',
    );
  });
});
