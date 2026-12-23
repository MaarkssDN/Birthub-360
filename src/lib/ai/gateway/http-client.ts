/**
 * Transporte HTTP genérico e compatível com Chat Completions (formato OpenAI), compartilhado
 * pelos três adapters de provedor (providers/groq.provider.ts, openai.provider.ts,
 * litellm.provider.ts). Nenhum deles fala com `fetch` diretamente — todos passam por aqui, o que
 * garante timeout, normalização de payload e leitura de erro padronizados entre provedores
 * (critério de aceite: "erros e respostas padronizados entre providers").
 */
import { readProviderError } from './redaction.js';
import type {
  ChatCompletionMessage,
  ChatCompletionResponse,
  ChatCompletionToolDefinition,
} from './types.js';

const DEFAULT_GATEWAY_TIMEOUT_MS = 30_000;
const DEFAULT_FALLBACK_TIMEOUT_MS = 60_000;
export const DEFAULT_GATEWAY_DEADLINE_MS = 180_000;
export const MAX_GATEWAY_DEADLINE_MS = 300_000;

export function readBoundedInteger(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function normalizeTemperature(value: number): number {
  if (!Number.isFinite(value)) return 0.7;
  return Math.min(2, Math.max(0, value));
}

export function normalizeApiBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

/** Timeout usado no fallback entre provedores (Groq → OpenAI → LiteLLM), configurável via
 * `AI_FALLBACK_TIMEOUT_MS`. Único ponto que lê essa env var — todo adapter recebe o valor já
 * resolvido, nunca lê `process.env` diretamente. */
export function resolveFallbackTimeoutMs(): number {
  return readBoundedInteger(
    process.env.AI_FALLBACK_TIMEOUT_MS,
    DEFAULT_FALLBACK_TIMEOUT_MS,
    5_000,
    120_000,
  );
}

/**
 * Deadline da invocação completa do gateway (provider + fallback/retries + rounds de tools),
 * configurável por chamada ou via `AI_GATEWAY_DEADLINE_MS`. Valor inválido cai no default
 * seguro; valor abusivo é limitado ao teto. Sem deadline explícito nunca fica sem bound.
 */
export function resolveGatewayDeadlineMs(requestedMs?: number): number {
  if (requestedMs !== undefined && Number.isFinite(requestedMs) && requestedMs > 0) {
    return Math.min(MAX_GATEWAY_DEADLINE_MS, Math.max(1, Math.round(requestedMs)));
  }
  return readBoundedInteger(
    process.env.AI_GATEWAY_DEADLINE_MS,
    DEFAULT_GATEWAY_DEADLINE_MS,
    5_000,
    MAX_GATEWAY_DEADLINE_MS,
  );
}

/** Timeout usado para chamadas de embedding, configurável via `AI_EMBEDDING_TIMEOUT_MS`. */
/**
 * Orçamento absoluto compartilhado (ex.: rota HTTP com chamadas sequenciais de reparo/fallback):
 * `deadlineAt` é o teto da rota inteira e cada invocação só recebe o RESTANTE — sem ele, cada
 * chamada reiniciaria o deadline e a rota duraria N× o orçamento. Retorna null se já estourou
 * (quem chama lança o erro 504 do seu contrato); `deadlineMs` efetivo é o menor entre o pedido
 * e o restante. `deadlineAt` inválido é ignorado (cai no deadlineMs/default seguro).
 */
export function resolveInvocationDeadline(
  requestedMs?: number,
  deadlineAt?: number,
  now: number = Date.now(),
): { deadlineMs: number; deadlineAt: number } | null {
  const baseMs = resolveGatewayDeadlineMs(requestedMs);
  if (deadlineAt === undefined || !Number.isFinite(deadlineAt)) {
    return { deadlineMs: baseMs, deadlineAt: now + baseMs };
  }
  const remainingMs = Math.floor(deadlineAt - now);
  if (remainingMs <= 0) return null;
  const deadlineMs = Math.min(baseMs, remainingMs);
  return { deadlineMs, deadlineAt: now + deadlineMs };
}

export function resolveEmbeddingTimeoutMs(): number {
  return readBoundedInteger(
    process.env.AI_EMBEDDING_TIMEOUT_MS,
    DEFAULT_GATEWAY_TIMEOUT_MS,
    5_000,
    120_000,
  );
}

/**
 * POST genérico no formato Chat Completions. `includeMetadata` existe porque só o LiteLLM local
 * aceita/usa os campos `user`/`metadata` hoje — Groq e OpenAI ignoram silenciosamente, mas
 * mandá-los mesmo assim vazaria o `agentContext` (nome interno do agente/serviço) para um
 * provedor externo sem necessidade.
 */
export async function requestChatCompletion(
  url: string,
  apiKey: string,
  model: string,
  messages: ChatCompletionMessage[],
  temperature: number,
  agentContext: string,
  timeoutMs: number,
  includeMetadata: boolean,
  options?: {
    maxTokens?: number;
    jsonMode?: boolean;
    tools?: ChatCompletionToolDefinition[];
    toolChoice?: 'auto' | 'none';
    /** Abort do chamador, combinado ao timeout: o que disparar primeiro cancela o fetch. */
    signal?: AbortSignal;
  },
): Promise<ChatCompletionResponse> {
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature: normalizeTemperature(temperature),
  };
  if (options?.maxTokens !== undefined) body.max_tokens = options.maxTokens;
  if (options?.jsonMode) body.response_format = { type: 'json_object' };
  if (options?.tools && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = options.toolChoice ?? 'auto';
  }
  if (includeMetadata) {
    body.user = agentContext.slice(0, 128);
    body.metadata = { agent: agentContext.slice(0, 128) };
  }

  options?.signal?.throwIfAborted();
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: options?.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await readProviderError(response)}`);
  }

  const data = (await response.json()) as ChatCompletionResponse;
  const message = data.choices?.[0]?.message;
  const content = message?.content;
  const hasToolCalls = Array.isArray(message?.tool_calls) && message.tool_calls.length > 0;
  if (!hasToolCalls && (typeof content !== 'string' || content.trim().length === 0)) {
    throw new Error('O provedor retornou uma resposta vazia.');
  }
  return data;
}
