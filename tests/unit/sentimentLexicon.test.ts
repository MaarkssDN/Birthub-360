// 75 Yara — léxico pt-BR: satisfação direta e negação (fixtures sintéticas).
import { describe, expect, it } from 'vitest';
import { analyzeCalibratedPtBrSentiment } from '../../src/lib/ai/nlp/sentiment.js';

describe('75 Yara — léxico de sentimento pt-BR', () => {
  it('reconhece satisfação direta antes fora do léxico', () => {
    expect(analyzeCalibratedPtBrSentiment('Achei ótimo o retorno da equipe.').sentiment).toBe(
      'POSITIVE',
    );
    expect(analyzeCalibratedPtBrSentiment('Gostei muito da proposta.').matchedColloquialisms).toContain(
      'satisfacao_direta',
    );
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
    expect(analyzeCalibratedPtBrSentiment('Não estou satisfeita com o atendimento.').sentiment).toBe(
      'NEGATIVE',
    );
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
