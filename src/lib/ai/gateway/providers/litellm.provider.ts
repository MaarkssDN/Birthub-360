/**
 * Adapter LiteLLM/Ollama (local ou self-hosted) — último recurso na cadeia de fallback, não a
 * primeira tentativa: nesta infraestrutura o Ollama processa uma única completion por vez
 * (confirmado por teste direto — três chamadas simultâneas faziam a segunda terminar em ~60s e a
 * terceira nunca terminar), então só vale a pena pagar esse gargalo depois de Groq/OpenAI já
 * terem falhado, nunca antes. Ver ../chat-model.ts para a ordem completa.
 */
import { env } from '../../../../config/env.js';
import { callProvider } from '../circuit-breaker.js';
import { normalizeApiBaseUrl, requestChatCompletion } from '../http-client.js';
import type { ChatCompletionResponse } from '../types.js';
import { requestFlowisePrediction } from './flowise.js';
import { requestOpenWebUiChatCompletion } from './openwebui.js';
import type { ProviderAdapter, ProviderChatParams } from './types.js';

function resolveBaseUrl(): string | undefined {
  const url = process.env.OLLAMA_BASE_URL || process.env.LITELLM_URL;
  return url ? normalizeApiBaseUrl(url) : undefined;
}

function resolveApiKey(): string {
  return process.env.LITELLM_KEY || process.env.OLLAMA_API_KEY || 'ollama';
}

// OS-3 Endpoints and configurations
export const FLOWISE_URL = env.FLOWISE_URL;
export const OPENWEBUI_URL = env.OPENWEBUI_URL;

export const litellmProvider: ProviderAdapter = {
  name: 'litellm',
  isConfigured(): boolean {
    // Flowise e OpenWebUI são independentes do LiteLLM/Ollama: FLOWISE_URL ou
    // OPENWEBUI_URL explícita também habilita este adapter (o default
    // localhost do env não conta — fail-closed).
    return Boolean(
      resolveBaseUrl() || process.env.FLOWISE_URL?.trim() || process.env.OPENWEBUI_URL?.trim(),
    );
  },
  async chatCompletion(params: ProviderChatParams): Promise<ChatCompletionResponse> {
    // C38: Flowise fala Prediction API ({question} -> {text}), não Chat
    // Completions — cliente próprio em ./flowise.ts, sem exigir LiteLLM.
    if (params.resolvedModel.startsWith('flowise/')) {
      return callProvider('litellm', () =>
        requestFlowisePrediction({
          baseUrl: process.env.FLOWISE_URL,
          apiKey: env.FLOWISE_SECRET_KEY,
          resolvedModel: params.resolvedModel,
          messages: params.messages,
          timeoutMs: params.timeoutMs,
          hasTools: Boolean(params.tools && params.tools.length > 0),
        }),
      );
    }
    // C38 (continuação): OpenWebUI é independente do LiteLLM — cliente
    // próprio em ./openwebui.ts (modelId puro, URL explícita, sem placeholder).
    if (params.resolvedModel.startsWith('openwebui/')) {
      return callProvider('litellm', () =>
        requestOpenWebUiChatCompletion({
          baseUrl: process.env.OPENWEBUI_URL,
          apiKey: env.OPENWEBUI_SECRET,
          resolvedModel: params.resolvedModel,
          messages: params.messages,
          temperature: params.temperature,
          timeoutMs: params.timeoutMs,
          maxTokens: params.maxTokens,
          jsonMode: params.jsonMode,
          tools: params.tools,
          toolChoice: params.toolChoice,
        }),
      );
    }
    const baseUrl = resolveBaseUrl();
    if (!baseUrl)
      throw new Error('LiteLLM/Ollama não está configurado (OLLAMA_BASE_URL/LITELLM_URL ausente).');

    const targetUrl = `${baseUrl}/v1/chat/completions`;
    const targetApiKey = resolveApiKey();

    return callProvider('litellm', () =>
      requestChatCompletion(
        targetUrl,
        targetApiKey,
        params.resolvedModel,
        params.messages,
        params.temperature,
        params.agentContext,
        params.timeoutMs,
        true, // LiteLLM usa user/metadata para atribuir a chamada ao agente que a originou.
        { tools: params.tools, toolChoice: params.toolChoice },
      ),
    );
  },
};

export { resolveApiKey as resolveLitellmApiKey, resolveBaseUrl as resolveLitellmBaseUrl };
