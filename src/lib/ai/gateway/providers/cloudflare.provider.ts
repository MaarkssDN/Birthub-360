/**
 * Adapter Cloudflare Workers AI — reserva depois do OpenRouter na cadeia de fallback (ver
 * `../chat-model.ts`). Usa o endpoint compatível com OpenAI da Workers AI:
 * `https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1/chat/completions`, com o
 * token da API no header `Authorization: Bearer`. Só entra na cadeia com CLOUDFLARE_API_TOKEN e
 * CLOUDFLARE_ACCOUNT_ID definidos.
 */
import { callProvider } from '../circuit-breaker.js';
import { requestChatCompletion } from '../http-client.js';
import { resolveCloudflareModelName } from '../model-routing.js';
import type { ChatCompletionResponse } from '../types.js';
import type { ProviderAdapter, ProviderChatParams } from './types.js';

// Os modelos de texto da Workers AI têm `max_tokens` padrão de 256 — curto demais para as
// respostas em JSON do gateway (Studio, enxame). Sem pedido explícito do chamador, usamos este teto.
export const CLOUDFLARE_DEFAULT_MAX_TOKENS = 4096;

/** Monta a URL do endpoint compatível com OpenAI da Workers AI para a conta informada. */
export function buildCloudflareChatUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId.trim())}/ai/v1/chat/completions`;
}

function readCloudflareCredentials(): { apiToken: string; accountId: string } | null {
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!apiToken || !accountId) return null;
  return { apiToken, accountId };
}

export const cloudflareProvider: ProviderAdapter = {
  name: 'cloudflare',
  isConfigured(): boolean {
    return readCloudflareCredentials() !== null;
  },
  async chatCompletion(params: ProviderChatParams): Promise<ChatCompletionResponse> {
    const credentials = readCloudflareCredentials();
    if (!credentials) {
      throw new Error(
        'Cloudflare Workers AI não está configurada (CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID ausentes).',
      );
    }

    return callProvider(
      'cloudflare',
      () =>
        requestChatCompletion(
          buildCloudflareChatUrl(credentials.accountId),
          credentials.apiToken,
          resolveCloudflareModelName(params.resolvedModel),
          params.messages,
          params.temperature,
          params.agentContext,
          params.timeoutMs,
          false, // não vaza agentContext para provedor externo
          {
            maxTokens: params.maxTokens ?? CLOUDFLARE_DEFAULT_MAX_TOKENS,
            tools: params.tools,
            toolChoice: params.toolChoice,
            signal: params.signal,
          },
        ),
      undefined,
      params.signal,
    );
  },
};
