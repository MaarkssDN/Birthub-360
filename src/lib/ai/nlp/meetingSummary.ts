// N29 — Resumo automático de reunião (75 Yara, Squad 70).
// Transcrição vira resumo, decisões, próximos passos e tarefas.
// Extrativo e determinístico, sem chamada de modelo e sem custo: reutiliza
// analyzeConversationPtBr (tópicos, sentimento, riscos, destaques) e só
// afirma o que foi dito — decisão/tarefa não detectada é lista vazia, nunca
// inventada. PII básica (e-mail, CPF formatado, telefone BR) é redigida de
// todo trecho ecoado; a entrada deve chegar sanitizada por Teca/Gaia.
import {
  analyzeConversationPtBr,
  redactBasicPii,
  type ConversationSentiment,
} from './conversationSummary.js';

export interface MeetingTurn {
  speaker: string;
  text: string;
  at?: string;
}

export interface MeetingActionItem {
  text: string;
  /** Dono só quando dito ("Maria ficou de…", "eu vou…"); senão null. */
  owner: string | null;
  /** Prazo só quando dito ("até sexta", "até 12/03"); senão null. */
  dueHint: string | null;
  sourceSpeaker: string;
}

export interface MeetingSummary {
  hasContent: boolean;
  summary: string;
  participants: string[];
  decisions: string[];
  actionItems: MeetingActionItem[];
  /** Perguntas sem fala posterior de outro participante. */
  openQuestions: string[];
  topics: { topic: string; messageCount: number }[];
  sentiment: ConversationSentiment;
  risks: string[];
  highlights: string[];
  suggestedNextSteps: string[];
  turnCount: number;
}

const DECISION_PATTERNS: readonly RegExp[] = [
  /\b(?:decidimos|ficou decidido|decisão|definimos|ficou definido|combinamos|acordamos)\b/i,
  /\b(?:aprovado|aprovada|fechado|fechamos|vamos com|seguimos com)\b/i,
];

const ACTION_PATTERNS: readonly RegExp[] = [
  /\b(?:vou|vamos|preciso|precisamos|temos que|tenho que)\s+(?:\w+\s+){0,2}?(?:enviar|mandar|agendar|marcar|ligar|retornar|preparar|revisar|aprovar|assinar|confirmar|levantar|montar|apresentar)\b/i,
  /\bficou de\s+(?:enviar|mandar|agendar|marcar|ligar|retornar|preparar|revisar|aprovar|assinar|confirmar|levantar|montar|apresentar)\b/i,
  /\b(?:pode|consegue)\s+(?:enviar|mandar|agendar|marcar|ligar|preparar|revisar|confirmar)\b/i,
];

const DUE_HINT =
  /\baté\s+(?:amanhã|hoje|segunda(?:-feira)?|terça(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|sábado|domingo|dia\s+\d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|o fim (?:do dia|da semana|do mês))\b/i;

const OWNER_PATTERNS: readonly RegExp[] = [
  /^([A-ZÀ-Ú][\p{L}]+)\s+ficou de\b/u,
  /\bficou com (?:o|a)\s+([A-ZÀ-Ú][\p{L}]+)\b/u,
  /\bresponsável[:\s]+([A-ZÀ-Ú][\p{L}]+)\b/u,
];

/** "Nome: fala" por linha; linha sem rótulo continua a fala anterior. */
export function parseMeetingTranscript(transcript: string): MeetingTurn[] {
  const turns: MeetingTurn[] = [];
  for (const rawLine of transcript.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([^:]{1,60}):\s+(.+)$/);
    const looksLikeSpeaker =
      match !== null && !/[.!?]$/.test(match[1]) && match[1].trim().split(/\s+/).length <= 4;
    if (looksLikeSpeaker && match) {
      turns.push({ speaker: match[1].trim(), text: match[2].trim() });
    } else if (turns.length > 0) {
      turns[turns.length - 1].text += ` ${line}`;
    } else {
      turns.push({ speaker: 'Sem identificação', text: line });
    }
  }
  return turns;
}

function sentencesOf(turn: MeetingTurn): string[] {
  return redactBasicPii(turn.text)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12);
}

function extractOwner(sentence: string, speaker: string): string | null {
  for (const pattern of OWNER_PATTERNS) {
    const match = sentence.match(pattern);
    if (match) return match[1];
  }
  if (/\b(?:eu\s+)?vou\b/i.test(sentence) && speaker !== 'Sem identificação') return speaker;
  return null;
}

export function summarizeMeeting(input: string | readonly MeetingTurn[]): MeetingSummary {
  const turns = (typeof input === 'string' ? parseMeetingTranscript(input) : [...input]).filter(
    (turn) => turn.text.trim().length > 0,
  );
  const participants = [...new Set(turns.map((turn) => turn.speaker))];

  const base = analyzeConversationPtBr(
    turns.map((turn) => ({ role: 'atendente' as const, text: turn.text, at: turn.at })),
  );

  const decisions: string[] = [];
  const actionItems: MeetingActionItem[] = [];
  const seen = new Set<string>();
  for (const turn of turns) {
    for (const sentence of sentencesOf(turn)) {
      const key = sentence.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (sentence.includes('?')) continue; // pergunta não é decisão nem tarefa
      if (DECISION_PATTERNS.some((pattern) => pattern.test(sentence))) {
        decisions.push(sentence);
      } else if (ACTION_PATTERNS.some((pattern) => pattern.test(sentence))) {
        actionItems.push({
          text: sentence,
          owner: extractOwner(sentence, turn.speaker),
          dueHint: sentence.match(DUE_HINT)?.[0] ?? null,
          sourceSpeaker: turn.speaker,
        });
      }
    }
  }

  const openQuestions: string[] = [];
  turns.forEach((turn, index) => {
    for (const sentence of sentencesOf(turn)) {
      if (!sentence.includes('?')) continue;
      const answeredLater = turns
        .slice(index + 1)
        .some((later) => later.speaker !== turn.speaker);
      if (!answeredLater && !openQuestions.includes(sentence)) openQuestions.push(sentence);
    }
  });

  const hasContent = turns.length > 0 && base.highlights.length > 0;
  const summary = !hasContent
    ? 'Sem conteúdo analisável na transcrição.'
    : [
        `Reunião com ${participants.length} participante(s): ${participants.join(', ')}.`,
        decisions.length > 0
          ? `Decisões: ${decisions.slice(0, 3).join(' ')}`
          : 'Nenhuma decisão explícita detectada.',
        actionItems.length > 0
          ? `Próximos passos: ${actionItems.length} tarefa(s) extraída(s) da transcrição.`
          : 'Nenhuma tarefa explícita detectada.',
        base.risks.length > 0 ? `Riscos sinalizados: ${base.risks.join(', ')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

  const suggestedNextSteps = [
    ...actionItems.map(
      (item) =>
        `${item.owner ? `${item.owner}: ` : ''}${item.text}${item.dueHint ? ` (${item.dueHint})` : ''}`,
    ),
    ...openQuestions.map((question) => `Responder: ${question}`),
  ];

  return {
    hasContent,
    summary,
    participants,
    decisions: decisions.slice(0, 10),
    actionItems: actionItems.slice(0, 20),
    openQuestions: openQuestions.slice(0, 10),
    topics: base.topics,
    sentiment: base.sentiment,
    risks: base.risks,
    highlights: base.highlights,
    suggestedNextSteps,
    turnCount: turns.length,
  };
}
