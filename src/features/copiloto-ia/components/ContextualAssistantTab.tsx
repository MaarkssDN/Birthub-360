import {
  Bot,
  Check,
  Copy,
  Download,
  RotateCcw,
  Send,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserRound,
} from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Badge } from '../../../components/ui/Badge.js';
import type { ActiveRecord } from '../../../contexts/activeRecord.js';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import {
  type ContextualAssistantEntityType,
  type ContextualAssistantSurface,
  copilotoIaApi,
} from '../copilotoIa.api.js';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  /** Avaliação local da resposta (só nesta sessão; nada vai ao servidor). */
  feedback?: 'util' | 'nao_util';
  /** Modelo e tokens da resposta, como devolvidos pelo servidor. */
  meta?: { model: string; totalTokens: number };
  /** Instante da mensagem (epoch ms), só exibição na sessão. */
  at?: number;
}

/** Horário local HH:MM da mensagem; vazio sem instante válido. */
export function formatMessageTime(at: number | undefined): string {
  if (!at || !Number.isFinite(at)) return '';
  return new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export interface ContextualAssistantEntityContext {
  entityType: ContextualAssistantEntityType;
  entityId: string;
  /** Rótulo visível do registro em foco — só exibição, nunca enviado ao backend. */
  label?: string;
}

interface ContextualAssistantTabProps {
  /** Lead em foco (dock/rota): vira contexto da tela, nunca permissão. */
  leadId?: string;
  /** Registro ativo completo (lead/empresa/contato/negócio), quando houver. */
  entityContext?: ContextualAssistantEntityContext;
}

/**
 * Contexto de entidade do assistente: `leadId` explícito (rota/dock) vence;
 * sem ele, usa o registro ativo da tela (lead/empresa/contato/negócio).
 * Documento não é entidade comercial do copiloto e fica fora. O rótulo é só
 * exibição na UI — ao backend vão apenas tipo e id, nunca permissão.
 */
export function deriveContextualEntityContext(
  leadId: string | undefined,
  activeRecord: ActiveRecord | null | undefined,
): ContextualAssistantEntityContext | undefined {
  if (leadId) {
    return {
      entityType: 'lead',
      entityId: leadId,
      label:
        activeRecord?.type === 'lead' && activeRecord.id === leadId
          ? activeRecord.label
          : undefined,
    };
  }
  if (!activeRecord || activeRecord.type === 'document') return undefined;
  return { entityType: activeRecord.type, entityId: activeRecord.id, label: activeRecord.label };
}

const SURFACES: { id: ContextualAssistantSurface; label: string }[] = [
  { id: 'crm', label: 'CRM' },
  { id: 'prospeccao', label: 'Prospecção' },
  { id: 'gestao', label: 'Gestão' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'metricas', label: 'Métricas' },
];

const ENTITY_LABELS: Record<ContextualAssistantEntityType, string> = {
  lead: 'lead',
  company: 'empresa',
  contact: 'contato',
  deal: 'negócio',
};

const SUGGESTIONS: Record<ContextualAssistantSurface, readonly string[]> = {
  crm: [
    'Qual é o próximo passo recomendado para o registro em foco?',
    'Prepare um rascunho de mensagem de follow-up.',
    'Quais riscos comerciais aparecem neste contexto?',
  ],
  prospeccao: [
    'Quais leads merecem prioridade de abordagem hoje?',
    'Prepare um rascunho de primeira abordagem.',
    'Quais objeções devo antecipar nesta prospecção?',
  ],
  gestao: [
    'Quais prioridades de gestão merecem atenção agora?',
    'Onde a operação comercial está travando?',
    'Resuma os riscos do time para esta semana.',
  ],
  pipeline: [
    'Resuma o pipeline e aponte os maiores riscos.',
    'Quais negócios estão parados há mais tempo?',
    'Quais próximos passos destravam o funil?',
  ],
  agenda: [
    'Quais reuniões e tarefas merecem atenção hoje?',
    'Prepare um roteiro curto para a próxima reunião.',
    'Quais compromissos estão sem próximo passo claro?',
  ],
  metricas: [
    'Quais métricas comerciais mudaram e por quê?',
    'Onde estão os maiores gargalos de conversão?',
    'Resuma a performance sem inventar números.',
  ],
};

/** Acompanhamentos oferecidos após uma resposta, por superfície. */
const FOLLOW_UPS: Record<ContextualAssistantSurface, readonly string[]> = {
  crm: [
    'Detalhe as evidências dessa leitura.',
    'Prepare o próximo passo em forma de rascunho.',
    'Resuma em 3 linhas para registrar no CRM.',
  ],
  prospeccao: [
    'Ordene por prioridade e explique o critério.',
    'Prepare um rascunho de abordagem para o primeiro da lista.',
    'Quais sinais indicariam desistir desses leads?',
  ],
  gestao: [
    'Transforme isso em prioridades da semana.',
    'Quem deveria ser o responsável por cada frente?',
    'Resuma em 3 linhas para a reunião de gestão.',
  ],
  pipeline: [
    'Quais negócios exigem ação ainda hoje?',
    'Prepare um rascunho de cobrança de próximo passo.',
    'Resuma o risco total do funil em 3 linhas.',
  ],
  agenda: [
    'Prepare a pauta da reunião mais importante.',
    'Quais compromissos podem ser remarcados?',
    'Resuma o dia em 3 linhas.',
  ],
  metricas: [
    'Detalhe as evidências por trás dos números.',
    'Compare com o período anterior, se houver dados.',
    'Resuma em 3 linhas para compartilhar com o time.',
  ],
};

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Segmentos do texto com o termo buscado marcado, sem depender de acento. */
export function highlightSegments(
  content: string,
  normalizedTerm: string,
): { text: string; highlighted: boolean }[] {
  if (!normalizedTerm) return [{ text: content, highlighted: false }];
  let normalized = '';
  const indexMap: number[] = [];
  for (let i = 0; i < content.length; i += 1) {
    const piece = normalizeSearch(content[i] ?? '');
    for (const char of piece) {
      normalized += char;
      indexMap.push(i);
    }
  }
  const segments: { text: string; highlighted: boolean }[] = [];
  let cursor = 0;
  let from = 0;
  for (;;) {
    const found = normalized.indexOf(normalizedTerm, from);
    if (found === -1) break;
    const start = indexMap[found] ?? content.length;
    const end = (indexMap[found + normalizedTerm.length - 1] ?? content.length - 1) + 1;
    if (start > cursor) segments.push({ text: content.slice(cursor, start), highlighted: false });
    segments.push({ text: content.slice(start, end), highlighted: true });
    cursor = end;
    from = found + normalizedTerm.length;
  }
  if (cursor < content.length) {
    segments.push({ text: content.slice(cursor), highlighted: false });
  }
  return segments.length > 0 ? segments : [{ text: content, highlighted: false }];
}

const STORAGE_PREFIX = '@birthhub:copiloto-contextual:';
const MAX_STORED_MESSAGES = 40;
const SURFACE_IDS = new Set<string>([
  'crm',
  'prospeccao',
  'gestao',
  'pipeline',
  'agenda',
  'metricas',
]);

export interface StoredContextualConversation {
  surface: ContextualAssistantSurface;
  messages: ChatMessage[];
  draft?: string;
}

/** Chave de continuidade por registro em foco; sem registro, conversa geral. */
export function contextualConversationKey(
  entityContext: ContextualAssistantEntityContext | undefined,
  leadId: string | undefined,
): string {
  if (entityContext) return `${entityContext.entityType}:${entityContext.entityId}`;
  if (leadId) return `lead:${leadId}`;
  return 'geral';
}

function sessionStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Continuidade só na sessão do navegador (sessionStorage, nunca
 * localStorage): sobrevive à troca de aba/registro e some ao fechar a aba.
 * Conteúdo malformado ou fora dos limites é descartado, nunca exibido.
 */
export function loadStoredConversation(key: string): StoredContextualConversation | null {
  const store = sessionStore();
  if (!store) return null;
  try {
    const raw = store.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredContextualConversation>;
    if (!parsed.surface || !SURFACE_IDS.has(parsed.surface) || !Array.isArray(parsed.messages)) {
      return null;
    }
    const messages = parsed.messages
      .filter(
        (m): m is ChatMessage =>
          !!m &&
          typeof m.id === 'number' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.length > 0 &&
          m.content.length <= 8_000,
      )
      .slice(-MAX_STORED_MESSAGES)
      .map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        ...(m.feedback === 'util' || m.feedback === 'nao_util' ? { feedback: m.feedback } : {}),
        ...(typeof m.at === 'number' && Number.isFinite(m.at) && m.at > 0 ? { at: m.at } : {}),
        ...(m.meta &&
        typeof m.meta.model === 'string' &&
        m.meta.model.length > 0 &&
        m.meta.model.length <= 128 &&
        typeof m.meta.totalTokens === 'number' &&
        Number.isFinite(m.meta.totalTokens) &&
        m.meta.totalTokens >= 0
          ? { meta: { model: m.meta.model, totalTokens: m.meta.totalTokens } }
          : {}),
      }));
    const draft =
      typeof parsed.draft === 'string' && parsed.draft.length <= 4_000 ? parsed.draft : '';
    return { surface: parsed.surface, messages, draft };
  } catch {
    return null;
  }
}

export function saveStoredConversation(key: string, value: StoredContextualConversation): void {
  const store = sessionStore();
  if (!store) return;
  try {
    if (value.messages.length === 0 && !value.draft) {
      store.removeItem(STORAGE_PREFIX + key);
      return;
    }
    store.setItem(
      STORAGE_PREFIX + key,
      JSON.stringify({
        surface: value.surface,
        messages: value.messages.slice(-MAX_STORED_MESSAGES),
        draft: value.draft ?? '',
      }),
    );
  } catch {
    // Cota/indisponibilidade do storage não pode quebrar o chat.
  }
}

export function clearStoredConversation(key: string): void {
  try {
    sessionStore()?.removeItem(STORAGE_PREFIX + key);
  } catch {
    // Idem: limpar é melhor esforço; o estado em memória já foi limpo.
  }
}

/**
 * Exportação local da conversa em Markdown: só o que está na tela (superfície,
 * registro em foco e mensagens). Nenhum dado de sessão/permissão entra no arquivo.
 */
/** Contagem local das avaliações útil/não útil desta conversa. */
export function conversationFeedbackSummary(messages: ChatMessage[]): {
  util: number;
  naoUtil: number;
} {
  return {
    util: messages.filter((m) => m.feedback === 'util').length,
    naoUtil: messages.filter((m) => m.feedback === 'nao_util').length,
  };
}

/** Perguntas e respostas desta conversa. */
export function conversationMessageCounts(messages: ChatMessage[]): {
  perguntas: number;
  respostas: number;
} {
  return {
    perguntas: messages.filter((m) => m.role === 'user').length,
    respostas: messages.filter((m) => m.role === 'assistant').length,
  };
}

/** Total de tokens das respostas com metadado nesta conversa. */
export function conversationTotalTokens(messages: ChatMessage[]): number {
  return messages.reduce((total, message) => total + (message.meta?.totalTokens ?? 0), 0);
}

/** Média de tokens por resposta com metadado; 0 sem metadado. */
export function conversationAverageTokens(messages: ChatMessage[]): number {
  const withMeta = messages.filter((m) => m.meta);
  if (withMeta.length === 0) return 0;
  return Math.round(conversationTotalTokens(messages) / withMeta.length);
}

/** Duração entre a primeira e a última mensagem com instante; vazio sem base. */
export function conversationDurationLabel(messages: ChatMessage[]): string {
  const times = messages
    .map((m) => m.at)
    .filter((at): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0);
  if (times.length < 2) return '';
  const minutes = Math.round((Math.max(...times) - Math.min(...times)) / 60_000);
  if (minutes < 1) return 'menos de 1 min de conversa';
  if (minutes < 60) return `${minutes} min de conversa`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, '0')} de conversa` : `${hours}h de conversa`;
}

/** Modelos únicos das respostas com metadado, em ordem de aparição. */
export function conversationModels(messages: ChatMessage[]): string[] {
  return [...new Set(messages.flatMap((m) => (m.meta ? [m.meta.model] : [])))];
}

/** Total de caracteres das mensagens desta conversa. */
export function conversationTotalCharacters(messages: ChatMessage[]): number {
  return messages.reduce((total, message) => total + message.content.length, 0);
}

/** Total de palavras das mensagens desta conversa. */
export function conversationTotalWords(messages: ChatMessage[]): number {
  return messages.reduce(
    (total, message) => total + message.content.trim().split(/\s+/).filter(Boolean).length,
    0,
  );
}

/** Tempo de leitura estimado a 200 palavras por minuto; vazio sem palavras. */
export function conversationReadingTimeLabel(messages: ChatMessage[]): string {
  const words = conversationTotalWords(messages);
  if (words === 0) return '';
  const minutes = Math.max(1, Math.round(words / 200));
  return `leitura de ~${minutes} min`;
}

/** Maior resposta em caracteres; 0 sem resposta. */
export function conversationLongestAnswerCharacters(messages: ChatMessage[]): number {
  return messages
    .filter((message) => message.role === 'assistant')
    .reduce((longest, message) => Math.max(longest, message.content.length), 0);
}

/** Menor resposta em caracteres; 0 sem resposta. */
export function conversationShortestAnswerCharacters(messages: ChatMessage[]): number {
  const answers = messages.filter((message) => message.role === 'assistant');
  return answers.length === 0 ? 0 : Math.min(...answers.map((message) => message.content.length));
}

/** Média de caracteres por resposta; 0 sem resposta. */
export function conversationAverageAnswerCharacters(messages: ChatMessage[]): number {
  const answers = messages.filter((message) => message.role === 'assistant');
  return answers.length === 0
    ? 0
    : Math.round(
        answers.reduce((total, message) => total + message.content.length, 0) / answers.length,
      );
}

/** Maior pergunta em caracteres; 0 sem pergunta. */
export function conversationLongestQuestionCharacters(messages: ChatMessage[]): number {
  return messages
    .filter((message) => message.role === 'user')
    .reduce((longest, message) => Math.max(longest, message.content.length), 0);
}

/** Menor pergunta em caracteres; 0 sem pergunta. */
export function conversationShortestQuestionCharacters(messages: ChatMessage[]): number {
  const questions = messages.filter((message) => message.role === 'user');
  return questions.length === 0
    ? 0
    : Math.min(...questions.map((message) => message.content.length));
}

/** Média de caracteres por pergunta; 0 sem pergunta. */
export function conversationAverageQuestionCharacters(messages: ChatMessage[]): number {
  const questions = messages.filter((message) => message.role === 'user');
  return questions.length === 0
    ? 0
    : Math.round(
        questions.reduce((total, message) => total + message.content.length, 0) / questions.length,
      );
}

/** Total de caracteres das respostas; 0 sem resposta. */
export function conversationAnswerCharacters(messages: ChatMessage[]): number {
  return messages
    .filter((message) => message.role === 'assistant')
    .reduce((total, message) => total + message.content.length, 0);
}

/** Total de caracteres das perguntas; 0 sem pergunta. */
export function conversationQuestionCharacters(messages: ChatMessage[]): number {
  return messages
    .filter((message) => message.role === 'user')
    .reduce((total, message) => total + message.content.length, 0);
}

/** Total de palavras das respostas; 0 sem resposta. */
export function conversationAnswerWords(messages: ChatMessage[]): number {
  return conversationTotalWords(messages.filter((message) => message.role === 'assistant'));
}

/** Total de palavras das perguntas; 0 sem pergunta. */
export function conversationQuestionWords(messages: ChatMessage[]): number {
  return conversationTotalWords(messages.filter((message) => message.role === 'user'));
}

/** Média de palavras por resposta; 0 sem resposta. */
export function conversationAverageAnswerWords(messages: ChatMessage[]): number {
  const answers = messages.filter((message) => message.role === 'assistant');
  return answers.length === 0 ? 0 : Math.round(conversationAnswerWords(messages) / answers.length);
}

/** Média de palavras por pergunta; 0 sem pergunta. */
export function conversationAverageQuestionWords(messages: ChatMessage[]): number {
  const questions = messages.filter((message) => message.role === 'user');
  return questions.length === 0
    ? 0
    : Math.round(conversationQuestionWords(messages) / questions.length);
}

/** Maior resposta em palavras; 0 sem resposta. */
export function conversationLongestAnswerWords(messages: ChatMessage[]): number {
  return Math.max(
    0,
    ...messages
      .filter((message) => message.role === 'assistant')
      .map((message) => conversationTotalWords([message])),
  );
}

/** Menor resposta em palavras; 0 sem resposta. */
export function conversationShortestAnswerWords(messages: ChatMessage[]): number {
  const answers = messages.filter((message) => message.role === 'assistant');
  return answers.length === 0
    ? 0
    : Math.min(...answers.map((message) => conversationTotalWords([message])));
}

/** Maior pergunta em palavras; 0 sem pergunta. */
export function conversationLongestQuestionWords(messages: ChatMessage[]): number {
  return Math.max(
    0,
    ...messages
      .filter((message) => message.role === 'user')
      .map((message) => conversationTotalWords([message])),
  );
}

/** Menor pergunta em palavras; 0 sem pergunta. */
export function conversationShortestQuestionWords(messages: ChatMessage[]): number {
  const questions = messages.filter((message) => message.role === 'user');
  return questions.length === 0
    ? 0
    : Math.min(...questions.map((message) => conversationTotalWords([message])));
}

/** Média de caracteres por mensagem; 0 sem mensagem. */
export function conversationAverageMessageCharacters(messages: ChatMessage[]): number {
  return messages.length === 0
    ? 0
    : Math.round(conversationTotalCharacters(messages) / messages.length);
}

/** Média de palavras por mensagem; 0 sem mensagem. */
export function conversationAverageMessageWords(messages: ChatMessage[]): number {
  return messages.length === 0 ? 0 : Math.round(conversationTotalWords(messages) / messages.length);
}

/** Maior mensagem em caracteres; 0 sem mensagem. */
export function conversationLongestMessageCharacters(messages: ChatMessage[]): number {
  return Math.max(0, ...messages.map((message) => message.content.length));
}

/** Menor mensagem em caracteres; 0 sem mensagem. */
export function conversationShortestMessageCharacters(messages: ChatMessage[]): number {
  return messages.length === 0 ? 0 : Math.min(...messages.map((message) => message.content.length));
}

/** Maior mensagem em palavras; 0 sem mensagem. */
export function conversationLongestMessageWords(messages: ChatMessage[]): number {
  return Math.max(0, ...messages.map((message) => conversationTotalWords([message])));
}

/** Menor mensagem em palavras; 0 sem mensagem. */
export function conversationShortestMessageWords(messages: ChatMessage[]): number {
  return messages.length === 0
    ? 0
    : Math.min(...messages.map((message) => conversationTotalWords([message])));
}

/** Percentual de avaliações úteis entre as avaliadas; 0 sem avaliação. */
export function conversationUsefulFeedbackPercent(messages: ChatMessage[]): number {
  const { util, naoUtil } = conversationFeedbackSummary(messages);
  return util + naoUtil === 0 ? 0 : Math.round((util / (util + naoUtil)) * 100);
}

/** Respostas com metadado de modelo/tokens nesta conversa. */
export function conversationResponsesWithMeta(messages: ChatMessage[]): number {
  return messages.filter((message) => message.meta).length;
}

/** Mensagens com instante válido nesta conversa. */
export function conversationDatedMessages(messages: ChatMessage[]): number {
  return messages.filter(
    (message) => typeof message.at === 'number' && Number.isFinite(message.at) && message.at > 0,
  ).length;
}

/** Maior total de tokens de uma resposta com metadado. */
export function conversationMaxTokens(messages: ChatMessage[]): number {
  const totals = messages.flatMap((message) => (message.meta ? [message.meta.totalTokens] : []));
  return totals.length ? Math.max(...totals) : 0;
}

/** Menor total de tokens de uma resposta com metadado. */
export function conversationMinTokens(messages: ChatMessage[]): number {
  const totals = messages.flatMap((message) => (message.meta ? [message.meta.totalTokens] : []));
  return totals.length ? Math.min(...totals) : 0;
}

/** Amplitude entre maior e menor total de tokens por resposta. */
export function conversationTokensRange(messages: ChatMessage[]): number {
  return conversationMaxTokens(messages) - conversationMinTokens(messages);
}

/** Mediana do total de tokens por resposta com metadado. */
export function conversationMedianTokens(messages: ChatMessage[]): number {
  const totals = messages
    .flatMap((message) => (message.meta ? [message.meta.totalTokens] : []))
    .sort((a, b) => a - b);
  if (!totals.length) return 0;
  const middle = Math.floor(totals.length / 2);
  return totals.length % 2 ? totals[middle] : Math.round((totals[middle - 1] + totals[middle]) / 2);
}

/** Desvio padrão do total de tokens por resposta com metadado. */
export function conversationTokensStdDev(messages: ChatMessage[]): number {
  const totals = messages.flatMap((message) => (message.meta ? [message.meta.totalTokens] : []));
  if (!totals.length) return 0;
  const mean = totals.reduce((sum, total) => sum + total, 0) / totals.length;
  const variance = totals.reduce((sum, total) => sum + (total - mean) ** 2, 0) / totals.length;
  return Math.round(Math.sqrt(variance));
}

/** Variância do total de tokens por resposta com metadado. */
export function conversationTokensVariance(messages: ChatMessage[]): number {
  const totals = messages.flatMap((message) => (message.meta ? [message.meta.totalTokens] : []));
  if (!totals.length) return 0;
  const mean = totals.reduce((sum, total) => sum + total, 0) / totals.length;
  return Math.round(totals.reduce((sum, total) => sum + (total - mean) ** 2, 0) / totals.length);
}

/** Coeficiente de variação (%) do total de tokens por resposta. */
export function conversationTokensCvPercent(messages: ChatMessage[]): number {
  const mean = conversationAverageTokens(messages);
  return mean ? Math.round((conversationTokensStdDev(messages) / mean) * 100) : 0;
}

/** Erro padrão da média do total de tokens por resposta. */
export function conversationTokensStdError(messages: ChatMessage[]): number {
  const count = conversationResponsesWithMeta(messages);
  return count ? Math.round(conversationTokensStdDev(messages) / Math.sqrt(count)) : 0;
}

/** Margem de erro aproximada (95%) da média de tokens por resposta. */
export function conversationTokensMarginError(messages: ChatMessage[]): number {
  return Math.round(1.96 * conversationTokensStdError(messages));
}

/** Intervalo aproximado (95%) da média de tokens, sem ir abaixo de zero. */
export function conversationTokensIntervalLabel(messages: ChatMessage[]): string {
  const average = conversationAverageTokens(messages);
  const margin = conversationTokensMarginError(messages);
  return `${Math.max(0, average - margin)}–${average + margin}`;
}

/** Largura do intervalo aproximado (95%) da média de tokens. */
export function conversationTokensIntervalWidth(messages: ChatMessage[]): number {
  const average = conversationAverageTokens(messages);
  const margin = conversationTokensMarginError(messages);
  return average + margin - Math.max(0, average - margin);
}

/** Amplitude interquartil (IQR) do total de tokens por resposta. */
export function conversationTokensIqr(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const percentile = (ratio: number) => {
    const index = (values.length - 1) * ratio;
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    return values[lower] + (values[upper] - values[lower]) * (index - lower);
  };
  return Math.round(percentile(0.75) - percentile(0.25));
}

/** Primeiro quartil (Q1) do total de tokens por resposta. */
export function conversationTokensQ1(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.25;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Terceiro quartil (Q3) do total de tokens por resposta. */
export function conversationTokensQ3(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.75;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 90 (P90) do total de tokens por resposta. */
export function conversationTokensP90(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.9;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 10 (P10) do total de tokens por resposta. */
export function conversationTokensP10(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.1;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 95 (P95) do total de tokens por resposta. */
export function conversationTokensP95(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.95;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 5 (P5) do total de tokens por resposta. */
export function conversationTokensP5(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.05;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude entre P90 e P10 do total de tokens por resposta. */
export function conversationTokensP90P10Range(messages: ChatMessage[]): number {
  return conversationTokensP90(messages) - conversationTokensP10(messages);
}

/** Amplitude entre P95 e P5 do total de tokens por resposta. */
export function conversationTokensP95P5Range(messages: ChatMessage[]): number {
  return conversationTokensP95(messages) - conversationTokensP5(messages);
}

/** Percentil 75 (P75) do total de tokens por resposta. */
export function conversationTokensP75(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.75;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 25 (P25) do total de tokens por resposta. */
export function conversationTokensP25(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.25;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude entre P75 e P25 do total de tokens por resposta. */
export function conversationTokensP75P25Range(messages: ChatMessage[]): number {
  return conversationTokensP75(messages) - conversationTokensP25(messages);
}

/** Percentil 80 (P80) do total de tokens por resposta. */
export function conversationTokensP80(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.8;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 20 (P20) do total de tokens por resposta. */
export function conversationTokensP20(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.2;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude entre P80 e P20 do total de tokens por resposta. */
export function conversationTokensP80P20Range(messages: ChatMessage[]): number {
  return conversationTokensP80(messages) - conversationTokensP20(messages);
}

/** Percentil 85 (P85) do total de tokens por resposta. */
export function conversationTokensP85(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.85;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 15 (P15) do total de tokens por resposta. */
export function conversationTokensP15(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.15;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude entre P85 e P15 do total de tokens por resposta. */
export function conversationTokensP85P15Range(messages: ChatMessage[]): number {
  return conversationTokensP85(messages) - conversationTokensP15(messages);
}

/** Percentil 65 (P65) do total de tokens por resposta. */
export function conversationTokensP65(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.65;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 35 (P35) do total de tokens por resposta. */
export function conversationTokensP35(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.35;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude P65-P35 do total de tokens por resposta. */
export function conversationTokensP65P35Range(messages: ChatMessage[]): number {
  return conversationTokensP65(messages) - conversationTokensP35(messages);
}

/** Percentil 70 (P70) do total de tokens por resposta. */
export function conversationTokensP70(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.7;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 30 (P30) do total de tokens por resposta. */
export function conversationTokensP30(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.3;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude P70-P30 do total de tokens por resposta. */
export function conversationTokensP70P30Range(messages: ChatMessage[]): number {
  return conversationTokensP70(messages) - conversationTokensP30(messages);
}

/** Percentil 60 (P60) do total de tokens por resposta. */
export function conversationTokensP60(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.6;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 40 (P40) do total de tokens por resposta. */
export function conversationTokensP40(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.4;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude P60-P40 do total de tokens por resposta. */
export function conversationTokensP60P40Range(messages: ChatMessage[]): number {
  return conversationTokensP60(messages) - conversationTokensP40(messages);
}

/** Percentil 55 (P55) do total de tokens por resposta. */
export function conversationTokensP55(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.55;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 45 (P45) do total de tokens por resposta. */
export function conversationTokensP45(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.45;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude P55-P45 do total de tokens por resposta. */
export function conversationTokensP55P45Range(messages: ChatMessage[]): number {
  return conversationTokensP55(messages) - conversationTokensP45(messages);
}

/** Percentil 52 (P52) do total de tokens por resposta. */
export function conversationTokensP52(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.52;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 48 (P48) do total de tokens por resposta. */
export function conversationTokensP48(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.48;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Amplitude P52-P48 do total de tokens por resposta. */
export function conversationTokensP52P48Range(messages: ChatMessage[]): number {
  return conversationTokensP52(messages) - conversationTokensP48(messages);
}

/** Percentil 51 (P51) do total de tokens por resposta. */
export function conversationTokensP51(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.51;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Percentil 49 (P49) do total de tokens por resposta. */
export function conversationTokensP49(messages: ChatMessage[]): number {
  const values = messages
    .filter((message) => message.meta)
    .map((message) => message.meta?.totalTokens ?? 0)
    .sort((a, b) => a - b);
  if (!values.length) return 0;
  const index = (values.length - 1) * 0.49;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(values[lower] + (values[upper] - values[lower]) * (index - lower));
}

/** Nome do arquivo exportado, com a data local para não sobrescrever exports. */
export function conversationExportFilename(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `copiloto-contextual-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.md`;
}

export function formatConversationMarkdown(input: {
  surface: ContextualAssistantSurface;
  entityLabel?: string;
  messages: ChatMessage[];
}): string {
  const surfaceLabel = SURFACES.find((item) => item.id === input.surface)?.label ?? input.surface;
  const lines = [
    '# Copiloto comercial contextual',
    '',
    `- Superfície: ${surfaceLabel}`,
    ...(input.entityLabel ? [`- Registro em foco: ${input.entityLabel}`] : []),
    ...(input.messages.length > 0
      ? [
          `- Mensagens: ${input.messages.length} no total · ${conversationMessageCounts(input.messages).perguntas} perguntas · ${conversationMessageCounts(input.messages).respostas} respostas`,
        ]
      : []),
    ...(conversationDurationLabel(input.messages)
      ? [
          `- Duração: ${conversationDurationLabel(input.messages)} · ${conversationDatedMessages(input.messages)} mensagens datadas`,
        ]
      : []),
    ...(input.messages.length > 0
      ? [
          `- Caracteres: ${conversationTotalCharacters(input.messages)} · Palavras: ${conversationTotalWords(input.messages)}${conversationReadingTimeLabel(input.messages) ? ` · Tempo de leitura: ${conversationReadingTimeLabel(input.messages).replace('leitura de ', '')}` : ''} · Média de caracteres por mensagem: ${conversationAverageMessageCharacters(input.messages)} · Média de palavras por mensagem: ${conversationAverageMessageWords(input.messages)} · Maior mensagem: ${conversationLongestMessageCharacters(input.messages)} caracteres · Menor mensagem: ${conversationShortestMessageCharacters(input.messages)} caracteres · Maior mensagem em palavras: ${conversationLongestMessageWords(input.messages)} palavras · Menor mensagem em palavras: ${conversationShortestMessageWords(input.messages)} palavras`,
        ]
      : []),
    ...(conversationLongestAnswerCharacters(input.messages) > 0
      ? [
          `- Maior resposta: ${conversationLongestAnswerCharacters(input.messages)} caracteres · Menor resposta: ${conversationShortestAnswerCharacters(input.messages)} caracteres · Média: ${conversationAverageAnswerCharacters(input.messages)} caracteres por resposta · Total das respostas: ${conversationAnswerCharacters(input.messages)} caracteres · Palavras das respostas: ${conversationAnswerWords(input.messages)} · Média de palavras: ${conversationAverageAnswerWords(input.messages)} por resposta · Maior resposta em palavras: ${conversationLongestAnswerWords(input.messages)} · Menor resposta em palavras: ${conversationShortestAnswerWords(input.messages)}`,
        ]
      : []),
    ...(conversationLongestQuestionCharacters(input.messages) > 0
      ? [
          `- Maior pergunta: ${conversationLongestQuestionCharacters(input.messages)} caracteres · Menor pergunta: ${conversationShortestQuestionCharacters(input.messages)} caracteres · Média: ${conversationAverageQuestionCharacters(input.messages)} caracteres por pergunta · Total das perguntas: ${conversationQuestionCharacters(input.messages)} caracteres · Palavras das perguntas: ${conversationQuestionWords(input.messages)} · Média de palavras: ${conversationAverageQuestionWords(input.messages)} por pergunta · Maior pergunta em palavras: ${conversationLongestQuestionWords(input.messages)} · Menor pergunta em palavras: ${conversationShortestQuestionWords(input.messages)}`,
        ]
      : []),
    ...(conversationModels(input.messages).length > 0
      ? [
          `- Modelos (${conversationModels(input.messages).length}): ${conversationModels(input.messages).join(', ')}`,
        ]
      : []),
    ...(conversationTotalTokens(input.messages) > 0
      ? [
          `- Tokens nesta conversa: ${conversationTotalTokens(input.messages)} (média de ${conversationAverageTokens(input.messages)} por resposta · ${conversationResponsesWithMeta(input.messages)} respostas com metadado · maior ${conversationMaxTokens(input.messages)} · menor ${conversationMinTokens(input.messages)} · amplitude ${conversationTokensRange(input.messages)} · mediana ${conversationMedianTokens(input.messages)} · desvio ${conversationTokensStdDev(input.messages)} · variância ${conversationTokensVariance(input.messages)} · CV ${conversationTokensCvPercent(input.messages)}% · erro padrão ${conversationTokensStdError(input.messages)} · margem ±${conversationTokensMarginError(input.messages)} · intervalo ${conversationTokensIntervalLabel(input.messages)} · largura ${conversationTokensIntervalWidth(input.messages)} · IQR ${conversationTokensIqr(input.messages)} · Q1 ${conversationTokensQ1(input.messages)} · Q3 ${conversationTokensQ3(input.messages)} · P90 ${conversationTokensP90(input.messages)} · P10 ${conversationTokensP10(input.messages)} · P95 ${conversationTokensP95(input.messages)} · P5 ${conversationTokensP5(input.messages)} · P90-P10 ${conversationTokensP90P10Range(input.messages)} · P95-P5 ${conversationTokensP95P5Range(input.messages)} · P75 ${conversationTokensP75(input.messages)} · P25 ${conversationTokensP25(input.messages)} · P75-P25 ${conversationTokensP75P25Range(input.messages)} · P80 ${conversationTokensP80(input.messages)} · P20 ${conversationTokensP20(input.messages)} · P80-P20 ${conversationTokensP80P20Range(input.messages)} · P85 ${conversationTokensP85(input.messages)} · P15 ${conversationTokensP15(input.messages)} · P85-P15 ${conversationTokensP85P15Range(input.messages)} · P65 ${conversationTokensP65(input.messages)} · P35 ${conversationTokensP35(input.messages)} · P65-P35 ${conversationTokensP65P35Range(input.messages)} · P70 ${conversationTokensP70(input.messages)} · P30 ${conversationTokensP30(input.messages)} · P70-P30 ${conversationTokensP70P30Range(input.messages)} · P60 ${conversationTokensP60(input.messages)} · P40 ${conversationTokensP40(input.messages)} · P60-P40 ${conversationTokensP60P40Range(input.messages)} · P55 ${conversationTokensP55(input.messages)} · P45 ${conversationTokensP45(input.messages)} · P55-P45 ${conversationTokensP55P45Range(input.messages)} · P52 ${conversationTokensP52(input.messages)} · P48 ${conversationTokensP48(input.messages)} · P52-P48 ${conversationTokensP52P48Range(input.messages)} · P51 ${conversationTokensP51(input.messages)} · P49 ${conversationTokensP49(input.messages)})`,
        ]
      : []),
    ...(conversationFeedbackSummary(input.messages).util +
      conversationFeedbackSummary(input.messages).naoUtil >
    0
      ? [
          `- Avaliações: ${conversationFeedbackSummary(input.messages).util + conversationFeedbackSummary(input.messages).naoUtil} avaliadas · ${conversationFeedbackSummary(input.messages).util} úteis · ${conversationFeedbackSummary(input.messages).naoUtil} não úteis · ${conversationUsefulFeedbackPercent(input.messages)}% úteis`,
        ]
      : []),
    '',
  ];
  for (const message of input.messages) {
    const time = formatMessageTime(message.at);
    lines.push(
      message.role === 'user' ? '## Você' : '## Copiloto',
      ...(time ? [`_${time}_`] : []),
      '',
      message.content,
      '',
    );
    if (message.feedback) {
      lines.push(`_Avaliação: ${message.feedback === 'util' ? 'útil' : 'não útil'}_`, '');
    }
    if (message.meta) {
      lines.push(`_Modelo: ${message.meta.model} · ${message.meta.totalTokens} tokens_`, '');
    }
  }
  return lines.join('\n');
}

/**
 * Chat do copiloto comercial contextual (Luca 74).
 *
 * A UI só envia mensagem, histórico curto e contexto da tela. Organização,
 * papel e permissões de tools são resolvidos no servidor a partir da sessão;
 * a matriz de autonomia (leitura automática, rascunho, aprovação humana e
 * bloqueios) é aplicada pelo backend em cada ferramenta.
 */
export function ContextualAssistantTab({ leadId, entityContext }: ContextualAssistantTabProps) {
  const conversationKey = contextualConversationKey(entityContext, leadId);
  const [surface, setSurface] = useState<ContextualAssistantSurface>(
    () => loadStoredConversation(conversationKey)?.surface ?? 'crm',
  );
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => loadStoredConversation(conversationKey)?.messages ?? [],
  );
  const [draft, setDraft] = useState(() => loadStoredConversation(conversationKey)?.draft ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{
    question: string;
    history: { role: 'user' | 'assistant'; content: string }[];
  } | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [copiedConversation, setCopiedConversation] = useState(false);
  const [search, setSearch] = useState('');
  const nextId = useRef(1);
  const logRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const nearBottomRef = useRef(true);
  const loadedKey = useRef(conversationKey);

  // Troca de registro em foco: carrega a conversa daquele registro.
  useEffect(() => {
    if (loadedKey.current === conversationKey) return;
    loadedKey.current = conversationKey;
    const stored = loadStoredConversation(conversationKey);
    setSurface(stored?.surface ?? 'crm');
    setMessages(stored?.messages ?? []);
    setDraft(stored?.draft ?? '');
    setError(null);
  }, [conversationKey]);

  useEffect(() => {
    if (loadedKey.current !== conversationKey) return;
    saveStoredConversation(conversationKey, { surface, messages, draft });
  }, [conversationKey, surface, messages, draft]);

  useEffect(() => {
    nextId.current = messages.reduce((max, m) => Math.max(max, m.id), 0) + 1;
  }, [messages]);

  // Rola à mensagem recente só se a pessoa já estava perto do fim ou acabou
  // de enviar a própria pergunta; quem lê o histórico não é arrastado (G4).
  // biome-ignore lint/correctness/useExhaustiveDependencies: deps são o gatilho da rolagem
  useEffect(() => {
    const log = logRef.current;
    // Sem o atalho "última é do usuário": após erro 503 a última mensagem é
    // a pergunta, e quem rolou para ler o histórico longo não pode ser
    // arrastado ao fim no envio/erro/retry. O envio próprio marca
    // nearBottomRef em ask(); retry não marca.
    if (log && nearBottomRef.current) {
      log.scrollTop = log.scrollHeight;
    }
  }, [messages, sending]);

  function onLogScroll() {
    const log = logRef.current;
    if (!log) return;
    nearBottomRef.current = log.scrollHeight - log.scrollTop - log.clientHeight <= 80;
  }

  function clearConversation() {
    clearStoredConversation(conversationKey);
    setMessages([]);
    setDraft('');
    setSearch('');
    setError(null);
    setFailed(null);
  }

  function conversationMarkdown() {
    return formatConversationMarkdown({
      surface,
      entityLabel: entityContext
        ? `${ENTITY_LABELS[entityContext.entityType]}${entityContext.label ? ` — ${entityContext.label}` : ''}`
        : leadId
          ? 'lead'
          : undefined,
      messages,
    });
  }

  async function copyConversation() {
    try {
      await navigator.clipboard.writeText(conversationMarkdown());
      setCopiedConversation(true);
    } catch {
      setError('Não foi possível copiar a conversa.');
    }
  }

  function exportConversation() {
    const markdown = conversationMarkdown();
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = conversationExportFilename(new Date());
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function toggleFeedback(message: ChatMessage, feedback: 'util' | 'nao_util') {
    setMessages((current) =>
      current.map((m) =>
        m.id === message.id
          ? { ...m, feedback: m.feedback === feedback ? undefined : feedback }
          : m,
      ),
    );
  }

  async function copyAnswer(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
    } catch {
      setError('Não foi possível copiar automaticamente; selecione o texto da resposta.');
    }
  }

  async function ask(
    question: string,
    retry?: { history: { role: 'user' | 'assistant'; content: string }[] },
  ) {
    const message = question.trim();
    if (!message || sending) return;

    const history =
      retry?.history ?? messages.slice(-8).map(({ role, content }) => ({ role, content }));
    if (!retry) {
      // Envio próprio rola ao fim; retry preserva a posição de leitura.
      nearBottomRef.current = true;
      setMessages((current) => [
        ...current,
        { id: nextId.current++, role: 'user', content: message, at: Date.now() },
      ]);
    }
    setDraft('');
    setError(null);
    setFailed(null);
    setSending(true);

    try {
      const result = await copilotoIaApi.askContextualAssistant({
        message,
        history,
        context: entityContext
          ? { surface, entityType: entityContext.entityType, entityId: entityContext.entityId }
          : leadId
            ? { surface, entityType: 'lead', entityId: leadId }
            : { surface },
      });
      setMessages((current) => [
        ...current,
        {
          id: nextId.current++,
          role: 'assistant',
          content: result.answer,
          at: Date.now(),
          meta: { model: result.model, totalTokens: result.usage.totalTokens },
        },
      ]);
    } catch {
      setFailed({ question: message, history });
      setError(
        'Não foi possível falar com o copiloto agora. Sua pergunta foi mantida no histórico; tente de novo.',
      );
    } finally {
      setSending(false);
      // Devolve o foco só se a pessoa não foi para outro controle (G4).
      const active = document.activeElement;
      if (!active || active === document.body || active === draftRef.current) {
        draftRef.current?.focus();
      }
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(draft);
  }

  function onRootKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Ctrl/Cmd+Shift+K: Ctrl/Cmd+K é da Command Palette do shell (achado Noa 31).
    if (
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      event.key.toLowerCase() === 'k' &&
      messages.length > 0
    ) {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopPropagation();
      searchRef.current?.focus();
      searchRef.current?.select();
    }
  }

  function onDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter durante composição IME confirma o caractere; não envia (ressalva G4).
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void ask(draft);
    }
  }

  const normalizedSearch = normalizeSearch(search.trim());
  const visibleMessages = normalizedSearch
    ? messages.filter((message) => normalizeSearch(message.content).includes(normalizedSearch))
    : messages;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: atalho Ctrl/Cmd+Shift+K escopado ao copiloto
    <div className="flex min-h-[28rem] flex-col gap-4" onKeyDown={onRootKeyDown}>
      <Card className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
          <p className="text-sm font-semibold text-ink">Autonomia governada</p>
          {(entityContext || leadId) && (
            <Badge variant="info">
              Contexto:{' '}
              {entityContext
                ? `${ENTITY_LABELS[entityContext.entityType]} em foco${entityContext.label ? ` — ${entityContext.label}` : ''}`
                : 'lead em foco'}
            </Badge>
          )}
        </div>
        <p className="text-sm text-ink-2">
          Leituras do CRM são automáticas. Propostas e mensagens ficam em rascunho; alterações
          externas exigem aprovação humana. Financeiro, exclusão e permissão são bloqueados.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="copiloto-contextual-surface" className="text-sm font-medium text-ink">
            Superfície
          </label>
          <select
            id="copiloto-contextual-surface"
            value={surface}
            onChange={(event) => setSurface(event.target.value as ContextualAssistantSurface)}
            disabled={sending}
            className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {SURFACES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-ink-2">
            A superfície orienta a leitura; não amplia permissões. O histórico fica só nesta sessão
            do navegador.
          </span>
          {messages.length > 0 && (
            <span className="text-xs text-ink-2">
              {messages.length} mensagens · {conversationMessageCounts(messages).perguntas}{' '}
              perguntas · {conversationMessageCounts(messages).respostas} respostas
            </span>
          )}
          {conversationDurationLabel(messages) && (
            <span className="text-xs text-ink-2">
              {conversationDurationLabel(messages)} · {conversationDatedMessages(messages)}{' '}
              mensagens datadas
            </span>
          )}
          {conversationModels(messages).length > 0 && (
            <span className="text-xs text-ink-2">
              Modelos ({conversationModels(messages).length}):{' '}
              {conversationModels(messages).join(', ')}
            </span>
          )}
          {messages.length > 0 && (
            <span className="text-xs text-ink-2">
              {conversationTotalCharacters(messages)} caracteres ·{' '}
              {conversationTotalWords(messages)} palavras na conversa
              {conversationReadingTimeLabel(messages)
                ? ` · ${conversationReadingTimeLabel(messages)}`
                : ''}{' '}
              · média de {conversationAverageMessageCharacters(messages)} caracteres por mensagem ·
              média de {conversationAverageMessageWords(messages)} palavras por mensagem · maior
              mensagem: {conversationLongestMessageCharacters(messages)} caracteres · menor
              mensagem: {conversationShortestMessageCharacters(messages)} caracteres · maior
              mensagem em palavras: {conversationLongestMessageWords(messages)} palavras · menor
              mensagem em palavras: {conversationShortestMessageWords(messages)} palavras
            </span>
          )}
          {conversationLongestAnswerCharacters(messages) > 0 && (
            <span className="text-xs text-ink-2">
              maior resposta: {conversationLongestAnswerCharacters(messages)} caracteres · menor
              resposta: {conversationShortestAnswerCharacters(messages)} caracteres · média:{' '}
              {conversationAverageAnswerCharacters(messages)} caracteres por resposta · total das
              respostas: {conversationAnswerCharacters(messages)} caracteres · palavras das
              respostas: {conversationAnswerWords(messages)} · média de palavras:{' '}
              {conversationAverageAnswerWords(messages)} por resposta · maior resposta em palavras:{' '}
              {conversationLongestAnswerWords(messages)} · menor resposta em palavras:{' '}
              {conversationShortestAnswerWords(messages)}
            </span>
          )}
          {conversationLongestQuestionCharacters(messages) > 0 && (
            <span className="text-xs text-ink-2">
              maior pergunta: {conversationLongestQuestionCharacters(messages)} caracteres · menor
              pergunta: {conversationShortestQuestionCharacters(messages)} caracteres · média:{' '}
              {conversationAverageQuestionCharacters(messages)} caracteres por pergunta · total das
              perguntas: {conversationQuestionCharacters(messages)} caracteres · palavras das
              perguntas: {conversationQuestionWords(messages)} · média de palavras:{' '}
              {conversationAverageQuestionWords(messages)} por pergunta · maior pergunta em
              palavras: {conversationLongestQuestionWords(messages)} · menor pergunta em palavras:{' '}
              {conversationShortestQuestionWords(messages)}
            </span>
          )}
          {conversationFeedbackSummary(messages).util +
            conversationFeedbackSummary(messages).naoUtil >
            0 && (
            <span className="text-xs text-ink-2">
              {conversationFeedbackSummary(messages).util +
                conversationFeedbackSummary(messages).naoUtil}{' '}
              avaliadas · {conversationFeedbackSummary(messages).util} úteis ·{' '}
              {conversationFeedbackSummary(messages).naoUtil} não úteis ·{' '}
              {conversationUsefulFeedbackPercent(messages)}% úteis
            </span>
          )}
          {conversationTotalTokens(messages) > 0 && (
            <span className="text-xs text-ink-2">
              {conversationTotalTokens(messages)} tokens nesta conversa · média de{' '}
              {conversationAverageTokens(messages)} por resposta ·{' '}
              {conversationResponsesWithMeta(messages)} respostas com metadado · maior{' '}
              {conversationMaxTokens(messages)} · menor {conversationMinTokens(messages)} ·
              amplitude {conversationTokensRange(messages)} · mediana{' '}
              {conversationMedianTokens(messages)} · desvio {conversationTokensStdDev(messages)} ·
              variância {conversationTokensVariance(messages)} · CV{' '}
              {conversationTokensCvPercent(messages)}% · erro padrão{' '}
              {conversationTokensStdError(messages)} · margem ±
              {conversationTokensMarginError(messages)} · intervalo{' '}
              {conversationTokensIntervalLabel(messages)} · largura{' '}
              {conversationTokensIntervalWidth(messages)} · IQR {conversationTokensIqr(messages)} ·
              Q1 {conversationTokensQ1(messages)} · Q3 {conversationTokensQ3(messages)} · P90{' '}
              {conversationTokensP90(messages)} · P10 {conversationTokensP10(messages)} · P95{' '}
              {conversationTokensP95(messages)} · P5 {conversationTokensP5(messages)} · P90-P10{' '}
              {conversationTokensP90P10Range(messages)} · P95-P5{' '}
              {conversationTokensP95P5Range(messages)} · P75 {conversationTokensP75(messages)} · P25{' '}
              {conversationTokensP25(messages)} · P75-P25 {conversationTokensP75P25Range(messages)}{' '}
              · P80 {conversationTokensP80(messages)} · P20 {conversationTokensP20(messages)} ·
              P80-P20 {conversationTokensP80P20Range(messages)} · P85{' '}
              {conversationTokensP85(messages)} · P15 {conversationTokensP15(messages)} · P85-P15{' '}
              {conversationTokensP85P15Range(messages)} · P65 {conversationTokensP65(messages)} ·
              P35 {conversationTokensP35(messages)} · P65-P35{' '}
              {conversationTokensP65P35Range(messages)} · P70 {conversationTokensP70(messages)} ·
              P30 {conversationTokensP30(messages)} · P70-P30{' '}
              {conversationTokensP70P30Range(messages)} · P60 {conversationTokensP60(messages)} ·
              P40 {conversationTokensP40(messages)} · P60-P40{' '}
              {conversationTokensP60P40Range(messages)} · P55 {conversationTokensP55(messages)} ·
              P45 {conversationTokensP45(messages)} · P55-P45{' '}
              {conversationTokensP55P45Range(messages)} · P52 {conversationTokensP52(messages)} ·
              P48 {conversationTokensP48(messages)} · P52-P48{' '}
              {conversationTokensP52P48Range(messages)} · P51 {conversationTokensP51(messages)} ·
              P49 {conversationTokensP49(messages)}
            </span>
          )}
          {messages.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={exportConversation}
            >
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Exportar conversa
            </Button>
          )}
          {messages.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={() => void copyConversation()}
            >
              {copiedConversation ? 'Conversa copiada' : 'Copiar conversa'}
            </Button>
          )}
          {messages.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={clearConversation}
            >
              <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Limpar conversa
            </Button>
          )}
          {messages.length > 0 && (
            <span className="flex items-center gap-2">
              <label htmlFor="copiloto-contextual-search" className="text-sm font-medium text-ink">
                Buscar no histórico
              </label>
              <input
                ref={searchRef}
                id="copiloto-contextual-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setSearch('');
                }}
                aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
                placeholder="Termo da conversa (Ctrl+Shift+K)"
                className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
              {normalizedSearch && (
                <>
                  <span className="text-xs text-ink-2" role="status">
                    {visibleMessages.length} de {messages.length} mensagens
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => setSearch('')}>
                    Limpar busca
                  </Button>
                </>
              )}
            </span>
          )}
        </div>
      </Card>

      <div
        ref={logRef}
        onScroll={onLogScroll}
        className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-line bg-surface-2/40 p-4"
        role="log"
        aria-live="polite"
        aria-label="Histórico do copiloto contextual"
      >
        {messages.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-2">
              Pergunte sobre a superfície escolhida ou o registro em foco. O copiloto lê os dados
              permitidos para a sua sessão antes de responder.
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS[surface].map((suggestion) => (
                <Button
                  key={suggestion}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={sending}
                  onClick={() => void ask(suggestion)}
                >
                  {suggestion}
                </Button>
              ))}
            </div>
          </div>
        ) : visibleMessages.length === 0 ? (
          <p className="text-sm text-ink-2">
            Nenhuma mensagem desta conversa contém “{search.trim()}”.
          </p>
        ) : (
          visibleMessages.map((message) => (
            <div
              key={message.id}
              className={`flex gap-2 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {message.role === 'assistant' && (
                <Bot className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              )}
              <div
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm ${
                  message.role === 'user'
                    ? // on-brand (#041c32) sobre brand (#00d4ff) = 9,74:1;
                      // branco sobre brand era 1,68:1 (axe color-contrast).
                      'bg-brand text-on-brand'
                    : 'border border-line bg-surface text-ink'
                }`}
              >
                <span className="sr-only">{message.role === 'user' ? 'Você: ' : 'Copiloto: '}</span>
                {highlightSegments(message.content, normalizedSearch).map((segment, index) =>
                  segment.highlighted ? (
                    <mark key={index} className="rounded-sm bg-amber-300/70 px-0.5 text-inherit">
                      {segment.text}
                    </mark>
                  ) : (
                    <span key={index}>{segment.text}</span>
                  ),
                )}
                {formatMessageTime(message.at) && (
                  <span
                    className={`mt-1 block text-xs ${
                      // Na bolha do usuário o fundo é brand: ink-2 ali era
                      // 4,28:1 (claro) / 1,21:1 (escuro); on-brand = 9,74:1.
                      message.role === 'user' ? 'font-medium text-on-brand' : 'text-ink-2'
                    }`}
                  >
                    {formatMessageTime(message.at)}
                  </span>
                )}
                {message.role === 'assistant' && message.meta && (
                  <span className="mt-2 block text-xs text-ink-2">
                    {message.meta.model} · {message.meta.totalTokens} tokens
                  </span>
                )}
                {message.role === 'assistant' && (
                  <span className="mt-2 block">
                    <button
                      type="button"
                      onClick={() => void copyAnswer(message)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      {copiedId === message.id ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedId === message.id ? 'Copiado' : 'Copiar resposta'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={message.feedback === 'util'}
                      onClick={() => toggleFeedback(message, 'util')}
                      className={`ml-3 inline-flex items-center gap-1 text-xs font-medium hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${message.feedback === 'util' ? 'text-brand' : 'text-ink-2'}`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                      Útil
                    </button>
                    <button
                      type="button"
                      aria-pressed={message.feedback === 'nao_util'}
                      onClick={() => toggleFeedback(message, 'nao_util')}
                      className={`ml-3 inline-flex items-center gap-1 text-xs font-medium hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${message.feedback === 'nao_util' ? 'text-danger-700' : 'text-ink-2'}`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Não útil
                    </button>
                  </span>
                )}
              </div>
              {message.role === 'user' && (
                <UserRound className="mt-1 h-4 w-4 shrink-0 text-ink-2" aria-hidden="true" />
              )}
            </div>
          ))
        )}
        {sending && (
          <p className="text-sm text-ink-2" role="status">
            Copiloto consultando os dados permitidos…
          </p>
        )}
      </div>

      {!sending && messages[messages.length - 1]?.role === 'assistant' && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Perguntas de acompanhamento"
        >
          <span className="text-xs font-medium text-ink-2">Continuar:</span>
          {FOLLOW_UPS[surface].map((followUp) => (
            <Button
              key={followUp}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void ask(followUp)}
            >
              {followUp}
            </Button>
          ))}
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center gap-2">
          {/* danger-700: #b91c1c claro / #fca5a5 escuro (AA); danger puro
              #ef4444 sobre branco era 3,76:1 (axe no estado de erro). */}
          <p role="alert" className="text-sm font-medium text-danger-700">
            {error}
          </p>
          {failed && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={() => void ask(failed.question, { history: failed.history })}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Tentar de novo
            </Button>
          )}
        </div>
      )}

      <form onSubmit={onSubmit} className="flex items-end gap-2">
        <div className="flex-1">
          <label htmlFor="copiloto-contextual-message" className="sr-only">
            Mensagem para o copiloto comercial
          </label>
          <textarea
            ref={draftRef}
            id="copiloto-contextual-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onDraftKeyDown}
            aria-describedby="copiloto-contextual-hint"
            maxLength={4_000}
            rows={3}
            placeholder="Ex.: quais negócios estão em risco e qual é o próximo passo?"
            className="w-full resize-y rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
          <p className="mt-1 text-right text-xs text-ink-2" aria-live="polite">
            {draft.length}/4000
            {draft.length >= 3600 && ` · restam ${4000 - draft.length}`}
          </p>
        </div>
        <p id="copiloto-contextual-hint" className="text-xs text-ink-2">
          Enter envia · Shift+Enter quebra a linha
        </p>
        <Button type="submit" disabled={sending || draft.trim().length === 0}>
          <Send className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {sending ? 'Enviando…' : 'Enviar'}
        </Button>
      </form>
    </div>
  );
}
