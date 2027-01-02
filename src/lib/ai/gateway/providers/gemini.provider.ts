import '../../../../config/env.js';
import { callProvider } from '../circuit-breaker.js';
import { requestChatCompletion } from '../http-client.js';
import type { ChatCompletionResponse } from '../types.js';
import type { ProviderAdapter, ProviderChatParams } from './types.js';

// Gemini via endpoint compatível com OpenAI da API do Google AI Studio.
// Modelo padrão do tier gratuito; GEMINI_MODEL sobrescreve sem tocar código.
// Cobrança depende da chave/conta: uso no CI exige evidência de tier sem billing
// (regra R$ 0 incremental) — este adapter sozinho não prova custo zero.
export const geminiProvider: ProviderAdapter = {
  name: 'gemini',
  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY);
  },
  async chatCompletion(params: ProviderChatParams): Promise<ChatCompletionResponse> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('Gemini não está configurado (GEMINI_API_KEY ausente).');

    const targetUrl = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

    return callProvider('gemini', () =>
      requestChatCompletion(
        targetUrl,
        apiKey,
        process.env.GEMINI_MODEL || 'gemini-2.0-flash',
        params.messages,
        params.temperature,
        params.agentContext,
        params.timeoutMs,
        false, // useLiteLlmMetadata
        { tools: params.tools, toolChoice: params.toolChoice },
      ),
    );
  },
};
