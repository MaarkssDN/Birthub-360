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
    // Flowise é independente do LiteLLM/Ollama: FLOWISE_URL explícita também
    // habilita este adapter (o default localhost do env não conta — fail-closed).
    return Boolean(resolveBaseUrl() || process.env.FLOWISE_URL?.trim());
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
    const baseUrl = resolveBaseUrl();
    if (!baseUrl)
      throw new Error('LiteLLM/Ollama não está configurado (OLLAMA_BASE_URL/LITELLM_URL ausente).');

    let targetUrl = `${baseUrl}/v1/chat/completions`;
    let targetApiKey = resolveApiKey();

    if (params.resolvedModel.startsWith('openwebui/')) {
      targetUrl = `${OPENWEBUI_URL}/api/chat/completions`;
      targetApiKey = env.OPENWEBUI_SECRET || '';
    }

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
