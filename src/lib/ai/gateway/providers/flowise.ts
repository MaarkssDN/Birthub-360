/**
 * Cliente Flowise (C38) — contrato real da Prediction API, não Chat Completions.
 *
 * Antes, o ramo `flowise/` do provider LiteLLM mandava payload OpenAI
 * ({model, messages}) para `POST /api/v1/prediction/` (sem chatflowId) e
 * esperava `choices[0].message.content` de volta: o Flowise nunca responderia
 * nesse formato, então a feature era um stub que só falhava (ou, pior, seria
 * "consertada" com resposta fabricada). O contrato real é:
 *   POST {FLOWISE_URL}/api/v1/prediction/{chatflowId}
 *   body: { question: string, history?: [{ role: 'userMessage'|'apiMessage', content }] }
 *   200:  { text: string, ... }
 * O modelo é endereçado como `flowise/<chatflowId>`. Sem chatflowId, sem
 * FLOWISE_URL explícita ou com tools (não suportadas neste contrato), o erro é
 * explícito — nunca sucesso fabricado (§32: sem fallback enganoso).
 */
import { readProviderError } from '../redaction.js';
import type { ChatCompletionMessage, ChatCompletionResponse } from '../types.js';

const CHATFLOW_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const PLACEHOLDER_KEYS = new Set(['change-this-flowise-secret', 'changeme', 'placeholder']);

export function parseFlowiseChatflowId(resolvedModel: string): string {
  const chatflowId = resolvedModel.slice('flowise/'.length).trim();
  if (!CHATFLOW_ID_PATTERN.test(chatflowId)) {
    throw new Error(
      'Modelo Flowise inválido: use "flowise/<chatflowId>" com o id do chatflow publicado.',
    );
  }
  return chatflowId;
}

export interface FlowiseHistoryEntry {
  role: 'userMessage' | 'apiMessage';
  content: string;
}

/** Última mensagem do usuário vira `question`; o restante vira `history`.
 * Mensagens `system` são prefixadas à pergunta (o Flowise não tem papel
 * system no histórico); mensagens `tool` não têm equivalente e falham alto. */
export function buildFlowiseRequest(messages: ChatCompletionMessage[]): {
  question: string;
  history: FlowiseHistoryEntry[];
} {
  const usable = messages.filter((m) => typeof m.content === 'string' && m.content.trim());
  if (usable.some((m) => m.role === 'tool')) {
    throw new Error('Flowise não suporta mensagens de ferramenta (tool) neste contrato.');
  }
  const lastUserIndex = usable.map((m) => m.role).lastIndexOf('user');
  if (lastUserIndex < 0) {
    throw new Error('Flowise exige ao menos uma mensagem do usuário como pergunta.');
  }
  const system = usable
    .filter((m) => m.role === 'system')
    .map((m) => (m.content as string).trim())
    .join('\n\n');
  const question = usable[lastUserIndex].content as string;
  const history: FlowiseHistoryEntry[] = usable
    .slice(0, lastUserIndex)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      role: m.role === 'user' ? ('userMessage' as const) : ('apiMessage' as const),
      content: m.content as string,
    }));
  return { question: system ? `${system}\n\n${question}` : question, history };
}

export async function requestFlowisePrediction(params: {
  baseUrl: string | undefined;
  apiKey?: string;
  resolvedModel: string;
  messages: ChatCompletionMessage[];
  timeoutMs: number;
  hasTools?: boolean;
}): Promise<ChatCompletionResponse> {
  if (params.hasTools) {
    throw new Error(
      'Flowise não suporta tool calling neste contrato; remova as tools ou use outro provedor.',
    );
  }
  const baseUrl = params.baseUrl?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('Flowise não está configurado (FLOWISE_URL ausente).');
  }
  const chatflowId = parseFlowiseChatflowId(params.resolvedModel);
  const { question, history } = buildFlowiseRequest(params.messages);
  const apiKey = params.apiKey?.trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey && !PLACEHOLDER_KEYS.has(apiKey)) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const response = await fetch(`${baseUrl}/api/v1/prediction/${encodeURIComponent(chatflowId)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(history.length > 0 ? { question, history } : { question }),
    signal: AbortSignal.timeout(params.timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await readProviderError(response)}`);
  }
  const data = (await response.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof data?.text === 'string' ? data.text : '';
  if (!text.trim()) {
    throw new Error('O Flowise retornou uma resposta vazia ou fora do contrato ({ text }).');
  }
  // Sem `usage`: o Flowise não reporta tokens aqui — fabricar seria métrica falsa.
  return {
    model: `flowise/${chatflowId}`,
    choices: [{ message: { content: text } }],
  };
}
