// Destino no repo (após destrave do clone): src/lib/ai/nlp/conversationSummary.ts
// Resumo extrativo determinístico + sentimento agregado pt-BR.
// Sem chamada de modelo, sem custo, sem dado real: pensado para rodar sobre
// texto já sanitizado (Teca/Gaia) e, como defesa extra, redige e-mail,
// CPF formatado (000.000.000-00) e telefone BR antes de ecoar qualquer trecho
// no resumo. CPF sem pontuação, nome e endereço não são desta função: a
// entrada tem de chegar sanitizada por Teca/Gaia.
import { analyzeCalibratedPtBrSentiment } from './sentiment.js';

export type ConversationRole = 'cliente' | 'atendente' | 'sistema';
export type ConversationSentiment = 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';

export interface ConversationMessage {
  role: ConversationRole;
  text: string;
  at?: string;
}

export interface ConversationAnalysis {
  summary: string;
  sentiment: ConversationSentiment;
  /** Score ponderado: mensagem do cliente pesa 2, do atendente pesa 1. */
  score: number;
  messageCount: number;
  counts: Record<ConversationSentiment, number>;
  /** Fração de mensagens analisáveis com algum marcador de sentimento (0–1). */
  sentimentCoverage: number;
  /**
   * Tendência do sentimento do cliente: compara a média de score da
   * primeira metade das mensagens do cliente com a segunda metade.
   * SEM_DADOS quando há menos de 2 mensagens do cliente.
   */
  sentimentTrend: 'MELHORANDO' | 'PIORANDO' | 'ESTAVEL' | 'SEM_DADOS';
  /** Tópicos comerciais detectados, por nº de mensagens que os citam. */
  topics: { topic: string; messageCount: number }[];
  /**
   * Urgência de atendimento derivada dos sinais já calculados:
   * ALTA com risco de churn ou piora com score negativo; MEDIA com
   * qualquer risco ou score negativo; BAIXA nos demais casos.
   */
  urgency: 'ALTA' | 'MEDIA' | 'BAIXA';
  /**
   * Perguntas do cliente sem resposta posterior do atendente
   * (mensagens do cliente com "?" depois da última fala do atendente),
   * com PII básica redigida.
   */
  openQuestions: string[];
  /** Próximo passo sugerido, derivado de urgência/perguntas/ações. */
  suggestedNextStep: string;
  highlights: string[];
  actionItems: string[];
  matchedColloquialisms: string[];
  risks: string[];
}

export interface ConversationAnalysisOptions {
  maxHighlights?: number;
}

const RISK_TAGS = new Set(['risco_churn', 'sarcasmo_ou_ironia', 'insatisfacao_direta']);

const TOPIC_WEIGHTS: readonly [RegExp, number][] = [
  [/\b(?:proposta|contrato|preço|preco|valor|desconto|prazo)\b/i, 3],
  [/\b(?:problema|erro|falha|cancelar|cancelamento|reclamação|reclamacao)\b/i, 3],
  [/\b(?:agendar|reunião|reuniao|retornar|ligar|enviar|mandar|aprovar|assinar)\b/i, 2],
  [/\b(?:aprovado|fechado|resolvido|confirmado)\b/i, 2],
];

const TOPIC_PATTERNS: readonly [string, RegExp][] = [
  ['preco', /\b(?:preço|preco|valor|desconto|mensalidade)\b/i],
  ['prazo', /\b(?:prazo|entrega|implantação|implantacao)\b/i],
  ['contrato', /\b(?:contrato|assinatura|assinar|renovação|renovacao)\b/i],
  ['proposta', /\b(?:proposta|orçamento|orcamento|cotação|cotacao)\b/i],
  ['suporte', /\b(?:problema|erro|falha|suporte|chamado)\b/i],
  ['agendamento', /\b(?:agendar|reunião|reuniao|remarcar|horário|horario)\b/i],
  ['cancelamento', /\b(?:cancelar|cancelamento|encerrar|rescindir)\b/i],
];

const ACTION_PATTERNS: readonly RegExp[] = [
  /\b(?:enviar|mandar|encaminhar)\b/i,
  /\b(?:agendar|marcar|remarcar)\b/i,
  /\b(?:retornar|ligar|chamar)\b/i,
  /\b(?:aprovar|assinar|confirmar)\b/i,
];

export function redactBasicPii(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail removido]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf removido]')
    .replace(/(?:\+?55\s?)?(?:\(\d{2}\)\s?)?9?\d{4}[- ]\d{4}\b/g, '[telefone removido]');
}

function normalize(text: string): string {
  return redactBasicPii(text).replace(/\s+/g, ' ').trim();
}

interface Sentence {
  role: ConversationRole;
  text: string;
  order: number;
  relevance: number;
}

function splitSentences(message: ConversationMessage, order: number): Sentence[] {
  return normalize(message.text)
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12)
    .map((text, index) => {
      let relevance = message.role === 'cliente' ? 1 : 0;
      for (const [pattern, weight] of TOPIC_WEIGHTS) {
        if (pattern.test(text)) relevance += weight;
      }
      relevance += Math.abs(analyzeCalibratedPtBrSentiment(text).score);
      return { role: message.role, text, order: order * 100 + index, relevance };
    });
}

export function analyzeConversationPtBr(
  messages: readonly ConversationMessage[],
  options: ConversationAnalysisOptions = {},
): ConversationAnalysis {
  const maxHighlights = Math.min(5, Math.max(1, options.maxHighlights ?? 3));
  const analyzable = messages.filter(
    (message) => message.role !== 'sistema' && message.text.trim().length > 0,
  );

  const counts: Record<ConversationSentiment, number> = {
    POSITIVE: 0,
    NEUTRAL: 0,
    NEGATIVE: 0,
  };
  const matched = new Set<string>();
  const customerScores: number[] = [];
  let score = 0;
  let withMarkers = 0;

  for (const message of analyzable) {
    const result = analyzeCalibratedPtBrSentiment(message.text);
    counts[result.sentiment] += 1;
    if (message.role === 'cliente') customerScores.push(result.score);
    score += result.score * (message.role === 'cliente' ? 2 : 1);
    if (result.matchedColloquialisms.length > 0) withMarkers += 1;
    for (const tag of result.matchedColloquialisms) matched.add(tag);
  }

  const seen = new Set<string>();
  const sentences = analyzable
    .flatMap((message, index) => splitSentences(message, index))
    .filter((sentence) => {
      const key = sentence.text.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const highlights = [...sentences]
    .sort((a, b) => b.relevance - a.relevance || a.order - b.order)
    .slice(0, maxHighlights)
    .sort((a, b) => a.order - b.order);

  const actionItems = sentences
    .filter((sentence) => ACTION_PATTERNS.some((pattern) => pattern.test(sentence.text)))
    .slice(0, 5)
    .map((sentence) => sentence.text);

  const matchedColloquialisms = [...matched];

  let sentimentTrend: ConversationAnalysis['sentimentTrend'] = 'SEM_DADOS';
  if (customerScores.length >= 2) {
    const middle = Math.floor(customerScores.length / 2);
    const average = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const delta = average(customerScores.slice(middle)) - average(customerScores.slice(0, middle));
    sentimentTrend = delta > 0 ? 'MELHORANDO' : delta < 0 ? 'PIORANDO' : 'ESTAVEL';
  }

  const topics = TOPIC_PATTERNS.map(([topic, pattern]) => ({
    topic,
    messageCount: analyzable.filter((message) => pattern.test(message.text)).length,
  }))
    .filter((entry) => entry.messageCount > 0)
    .sort((a, b) => b.messageCount - a.messageCount || a.topic.localeCompare(b.topic));

  const lastAgentIndex = analyzable.reduce(
    (last, message, index) => (message.role === 'atendente' ? index : last),
    -1,
  );
  const openQuestions = analyzable
    .filter(
      (message, index) =>
        index > lastAgentIndex && message.role === 'cliente' && message.text.includes('?'),
    )
    .map((message) => redactBasicPii(message.text.trim()));

  const risks = matchedColloquialisms.filter((tag) => RISK_TAGS.has(tag));
  const urgency: ConversationAnalysis['urgency'] =
    risks.includes('risco_churn') || (sentimentTrend === 'PIORANDO' && score < 0)
      ? 'ALTA'
      : risks.length > 0 || score < 0
        ? 'MEDIA'
        : 'BAIXA';

  const suggestedNextStep =
    urgency === 'ALTA'
      ? 'Priorizar contato imediato com o cliente para conter o risco detectado.'
      : openQuestions.length > 0
        ? 'Responder as perguntas em aberto do cliente.'
        : actionItems.length > 0
          ? 'Executar os itens de ação extraídos da conversa.'
          : 'Sem pendência detectada; manter acompanhamento normal.';

  return {
    summary:
      highlights.length === 0
        ? 'Sem conteúdo analisável na conversa.'
        : highlights
            .map(
              (sentence) =>
                `${sentence.role === 'cliente' ? 'Cliente' : 'Atendente'}: ${sentence.text}`,
            )
            .join(' '),
    sentiment: score < 0 ? 'NEGATIVE' : score > 0 ? 'POSITIVE' : 'NEUTRAL',
    score,
    messageCount: analyzable.length,
    counts,
    sentimentCoverage: analyzable.length === 0 ? 0 : withMarkers / analyzable.length,
    sentimentTrend,
    topics,
    highlights: highlights.map((sentence) => sentence.text),
    actionItems,
    matchedColloquialisms,
    risks,
    urgency,
    openQuestions,
    suggestedNextStep,
  };
}
