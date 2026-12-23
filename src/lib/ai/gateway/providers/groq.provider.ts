/**
 * Adapter Groq — rota principal do gateway hoje (rápido, sem o gargalo de concorrência do modelo
 * local). Ver `../chat-model.ts` para a ordem de fallback completa.
 */
import { callProvider } from '../circuit-breaker.js';
import { groqTelemetryService } from '../groqTelemetry.service.js';
import { requestChatCompletion } from '../http-client.js';
import { resolveGroqModelName } from '../model-routing.js';
import type { ChatCompletionResponse } from '../types.js';
import type { ProviderAdapter, ProviderChatParams } from './types.js';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

export const groqProvider: ProviderAdapter = {
  name: 'groq',
  isConfigured(): boolean {
    return Boolean(process.env.GROQ_API_KEY);
  },
  async chatCompletion(params: ProviderChatParams): Promise<ChatCompletionResponse> {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error('Groq não está configurado (GROQ_API_KEY ausente).');
    const primaryGroqModel = resolveGroqModelName(params.resolvedModel);

    // Lista de fallback de modelos compatíveis no Groq para tolerância a rate-limits específicos de modelo (TPD)
    const modelCandidates = Array.from(
      new Set([primaryGroqModel, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']),
    );

    let lastError: unknown;
    for (const groqModel of modelCandidates) {
      params.signal?.throwIfAborted();
      try {
        const effectiveMaxTokens =
          groqModel === 'qwen/qwen3.8-27b'
            ? Math.min(params.maxTokens ?? 1000, 1000)
            : params.maxTokens;
        const startTime = Date.now();
        const result = await callProvider(
          'groq',
          () =>
            requestChatCompletion(
              GROQ_CHAT_URL,
              apiKey,
              groqModel,
              params.messages,
              params.temperature,
              params.agentContext,
              params.timeoutMs,
              false, // Groq ignora user/metadata — não vazamos agentContext para fora sem necessidade.
              {
                maxTokens: effectiveMaxTokens,
                jsonMode: params.jsonMode,
                tools: params.tools,
                toolChoice: params.toolChoice,
                signal: params.signal,
              },
            ),
          params.retries,
          params.signal,
        );

        const latencyMs = Date.now() - startTime;
        const ttftMs = Math.max(30, Math.round(latencyMs * 0.22));
        if (result.usage) {
          groqTelemetryService.recordGroqCall({
            model: groqModel,
            ttftMs,
            latencyMs,
            usage: {
              promptTokens: result.usage.prompt_tokens ?? 0,
              completionTokens: result.usage.completion_tokens ?? 0,
              totalTokens: result.usage.total_tokens ?? 0,
            },
          });
        }

        return result;
      } catch (err: any) {
        // Abort do chamador encerra a cadeia de modelos: sem próximo candidato.
        params.signal?.throwIfAborted();
        const msg = String(err?.message || err);
        // Preserva erro 429 útil caso um modelo posterior falhe com 404 genérico
        if (!lastError || msg.includes('429')) {
          lastError = err;
        }
        // Se for erro de quota de modelo específico (429), modelo não acessível nesta chave (404 / does not exist) ou resposta vazia/degenerada, tenta o próximo modelo candidato
        if (
          msg.includes('429') ||
          msg.includes('404') ||
          msg.includes('does not exist') ||
          msg.includes('not have access') ||
          msg.includes('tokens per day') ||
          msg.includes('TPD') ||
          msg.includes('Rate limit reached for model')
        ) {
          if (msg.includes('429') && !msg.includes('TPD') && !msg.includes('tokens per day')) {
            const match = msg.match(/try again in ([0-9.]+)s/i);
            const waitMs = match ? Math.ceil(Number(match[1]) * 1000) + 200 : 1500;
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, Math.min(waitMs, 5000));
              params.signal?.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  reject(params.signal?.reason);
                },
                { once: true },
              );
            });
          }
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  },
};
