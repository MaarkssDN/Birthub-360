import { describe, expect, it } from 'vitest';
import { parseMeetingTranscript, summarizeMeeting } from '../nlp/meetingSummary.js';

// N29 — Resumo automático de reunião (75 Yara): transcrição → resumo,
// decisões, tarefas com dono/prazo quando ditos, perguntas abertas.
// Extrativo: nada é inventado quando a transcrição não diz.

const TRANSCRIPT = [
  'Ana: Bom dia, pessoal. Decidimos seguir com a proposta revisada para o cliente.',
  'Bruno: Perfeito. Maria ficou de enviar o contrato atualizado até sexta.',
  'Ana: Eu vou agendar a reunião de implantação até 12/03.',
  'Bruno: Precisamos revisar o prazo de entrega com o time técnico.',
  'Ana: Alguém sabe se o desconto foi aprovado pela diretoria?',
].join('\n');

describe('parseMeetingTranscript', () => {
  it('separa falas por rótulo e continua linha sem rótulo na fala anterior', () => {
    const turns = parseMeetingTranscript('Ana: primeira parte\nda mesma fala\nBruno: outra fala');
    expect(turns).toEqual([
      { speaker: 'Ana', text: 'primeira parte da mesma fala' },
      { speaker: 'Bruno', text: 'outra fala' },
    ]);
  });
});

describe('summarizeMeeting', () => {
  it('extrai participantes, decisão, tarefas com dono e prazo, e pergunta aberta', () => {
    const result = summarizeMeeting(TRANSCRIPT);
    expect(result.hasContent).toBe(true);
    expect(result.participants).toEqual(['Ana', 'Bruno']);
    expect(result.decisions).toHaveLength(1);
    expect(result.decisions[0]).toContain('Decidimos seguir com a proposta');
    expect(result.actionItems).toHaveLength(3);
    expect(result.actionItems[0]).toMatchObject({ owner: 'Maria', dueHint: 'até sexta' });
    expect(result.actionItems[1]).toMatchObject({ owner: 'Ana', dueHint: 'até 12/03' });
    expect(result.actionItems[2].owner).toBeNull();
    expect(result.openQuestions).toHaveLength(1);
    expect(result.openQuestions[0]).toContain('desconto foi aprovado');
    expect(result.summary).toContain('2 participante(s)');
    expect(result.suggestedNextSteps.length).toBeGreaterThanOrEqual(4);
  });

  it('não inventa decisão nem tarefa quando a transcrição não diz', () => {
    const result = summarizeMeeting([
      { speaker: 'Ana', text: 'O cliente comentou sobre o mercado e a concorrência atual.' },
      { speaker: 'Bruno', text: 'Ele também falou da equipe nova que entrou no mês passado.' },
    ]);
    expect(result.decisions).toEqual([]);
    expect(result.actionItems).toEqual([]);
    expect(result.summary).toContain('Nenhuma decisão explícita detectada.');
  });

  it('redige PII básica de todo trecho ecoado', () => {
    const result = summarizeMeeting(
      'Ana: Decidimos enviar a proposta para maria@empresa.com.br até amanhã.',
    );
    const everything = JSON.stringify(result);
    expect(everything).not.toContain('maria@empresa.com.br');
    expect(everything).toContain('[e-mail removido]');
  });

  it('transcrição vazia é declarada, sem resumo fabricado', () => {
    const result = summarizeMeeting('   \n  ');
    expect(result.hasContent).toBe(false);
    expect(result.summary).toBe('Sem conteúdo analisável na transcrição.');
    expect(result.actionItems).toEqual([]);
    expect(result.turnCount).toBe(0);
  });
});
