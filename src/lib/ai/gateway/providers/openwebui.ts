/**
 * Cliente OpenWebUI (C38, continuação) — contrato real da API, fail-closed.
 *
 * Contrato verificado na documentação oficial do Open WebUI
 * (docs.openwebui.com/reference/api): `POST {OPENWEBUI_URL}/api/chat/completions`
 * com `Authorization: Bearer <API key>`, body OpenAI-compatível
 * `{ model, messages, temperature }` onde `model` é o id puro do modelo na
 * instância (o mesmo listado por `GET /api/models`), e resposta
 * `{ choices: [{ message: { content } }], usage? }`.
 *
 * Antes, o ramo `openwebui/` do provider LiteLLM enviava o modelo com o
 * prefixo (`openwebui/<modelo>`, id que não existe na instância), exigia
 * LiteLLM/Ollama configurado antes, usava a URL default localhost do schema
 * de env sem o operador ter configurado nada e mandava o placeholder do
 * .env.example (ou vazio) como Authorization. Agora o modelo é endereçado
 * como `openwebui/<modelId>` e só o prefixo é removido; sem modelId, sem
 * OPENWEBUI_URL explícita, com erro HTTP ou resposta fora do contrato, o
 * erro é explícito — nunca sucesso fabricado (§32: sem fallback enganoso).
 * Sem chave real o Authorization é omitido (instância com auth desligada
 * funciona; com auth, o 401 aparece visível).
 */
import { normalizeTemperature } from '../http-client.js';
import { readProviderError } from '../redaction.js';
import type {
  ChatCompletionMessage,
  ChatCompletionResponse,
  ChatCompletionToolDefinition,
} from '../types.js';

const PLACEHOLDER_KEYS = new Set(['change-this-openwebui-secret', 'changeme', 'placeholder']);

export function parseOpenWebUiModelId(resolvedModel: string): string {
  const modelId = resolvedModel.slice('openwebui/'.length).trim();
  if (!modelId || /\s/.test(modelId)) {
    throw new Error(
      'Modelo OpenWebUI inválido: use "openwebui/<modelId>" com o id do modelo na instância (GET /api/models).',
    );
  }
  return modelId;
}

export async function requestOpenWebUiChatCompletion(params: {
  baseUrl: string | undefined;
  apiKey?: string;
  resolvedModel: string;
  messages: ChatCompletionMessage[];
  temperature: number;
  timeoutMs: number;
  maxTokens?: number;
  jsonMode?: boolean;
  tools?: ChatCompletionToolDefinition[];
  toolChoice?: 'auto' | 'none';
}): Promise<ChatCompletionResponse> {
  const baseUrl = params.baseUrl?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('OpenWebUI não está configurado (OPENWEBUI_URL ausente).');
  }
  const modelId = parseOpenWebUiModelId(params.resolvedModel);
  if (!Array.isArray(params.messages) || params.messages.length === 0) {
    throw new Error('OpenWebUI exige ao menos uma mensagem.');
  }
  const body: Record<string, unknown> = {
    model: modelId,
    messages: params.messages,
    temperature: normalizeTemperature(params.temperature),
    stream: false,
  };
  if (params.maxTokens !== undefined) body.max_tokens = params.maxTokens;
  if (params.jsonMode) body.response_format = { type: 'json_object' };
  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
    body.tool_choice = params.toolChoice ?? 'auto';
  }
  const apiKey = params.apiKey?.trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey && !PLACEHOLDER_KEYS.has(apiKey)) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const response = await fetch(`${baseUrl}/api/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(params.timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await readProviderError(response)}`);
  }
  const data = (await response.json().catch(() => null)) as ChatCompletionResponse | null;
  const message = data?.choices?.[0]?.message;
  const content = message?.content;
  const hasToolCalls = Array.isArray(message?.tool_calls) && message.tool_calls.length > 0;
  if (!hasToolCalls && (typeof content !== 'string' || !content.trim())) {
    throw new Error(
      'O OpenWebUI retornou uma resposta vazia ou fora do contrato ({ choices[0].message.content }).',
    );
  }
  const result: ChatCompletionResponse = {
    model: typeof data?.model === 'string' && data.model ? data.model : params.resolvedModel,
    choices: [{ message: { content: content ?? null, tool_calls: message?.tool_calls } }],
  };
  // Usage só se a instância reportar números reais — fabricar seria métrica falsa.
  const usage = data?.usage;
  if (usage && [usage.total_tokens, usage.prompt_tokens, usage.completion_tokens].some(
    (value) => typeof value === 'number' && Number.isFinite(value),
  )) {
    result.usage = {
      total_tokens: usage.total_tokens,
      prompt_tokens: usage.prompt_tokens,
      completion_tokens: usage.completion_tokens,
    };
  }
  return result;
}
