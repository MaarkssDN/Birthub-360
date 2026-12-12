/**
 * Fallback Groq → OpenRouter: quando o Groq devolve 429 (cota diária do plano gratuito), o
 * gateway precisa chegar ao OpenRouter com um id de modelo que o OpenRouter aceite — nunca com o
 * alias interno (`local-llama3`) nem com um id só do Groq. Sem rede: `fetch` é mockado.
 */
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../prisma.js', () => ({
  prisma: { aILog: { create: vi.fn() } },
}));

vi.mock('../../../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { __resetCircuitBreakerForTests, getAiModel } from '../../gateway.js';
import { __resetLatencyCacheForTests } from '../dynamic-routing.js';
import { DEFAULT_OPENROUTER_MODEL, resolveOpenRouterModelName } from '../model-routing.js';
import { openrouterProvider } from '../providers/openrouter.provider.js';

const PROVIDER_ENV_KEYS = [
  'GROQ_API_KEY',
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'VLLM_API_URL',
  'VLLM_BASE_URL',
  'VLLM_API_KEY',
  'OLLAMA_BASE_URL',
  'OLLAMA_API_KEY',
  'LITELLM_URL',
  'LITELLM_KEY',
] as const;

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function groqDailyQuotaResponse(): Response {
  return jsonResponse(
    {
      error: {
        message:
          'Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): Limit 200000, Used 199990, Requested 1500. Please try again in 7m12.5s.',
        type: 'tokens',
        code: 'rate_limit_exceeded',
      },
    },
    429,
  );
}

function sentModel(call: unknown[]): string {
  const init = call[1] as RequestInit;
  return JSON.parse(String(init.body)).model;
}

describe('resolveOpenRouterModelName', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('mapeia os aliases internos para ids válidos no OpenRouter', () => {
    vi.stubEnv('OPENROUTER_MODEL', undefined);
    expect(resolveOpenRouterModelName('local-llama3')).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(DEFAULT_OPENROUTER_MODEL).toBe('openai/gpt-oss-120b');
    expect(resolveOpenRouterModelName('local-llama3-fast')).toBe('openai/gpt-oss-20b');
    expect(resolveOpenRouterModelName('gpt-4o-mini')).toBe('openai/gpt-oss-20b');
    expect(resolveOpenRouterModelName('claude-sonnet')).toBe(DEFAULT_OPENROUTER_MODEL);
  });

  it('mantém o mapeamento dos aliases de código e dos pedidos explícitos openrouter/*', () => {
    vi.stubEnv('OPENROUTER_MODEL', 'meta-llama/llama-3.3-70b-instruct');
    expect(resolveOpenRouterModelName('qwen-coder')).toBe('qwen/qwen-2.5-coder-32b-instruct');
    expect(resolveOpenRouterModelName('deepseek-coder')).toBe('deepseek/deepseek-coder');
    expect(resolveOpenRouterModelName('openrouter/auto')).toBe('openrouter/auto');
  });

  it('passa ids fornecedor/modelo direto, mas nunca ids só do Groq', () => {
    vi.stubEnv('OPENROUTER_MODEL', undefined);
    expect(resolveOpenRouterModelName('anthropic/claude-3.5-haiku')).toBe(
      'anthropic/claude-3.5-haiku',
    );
    expect(resolveOpenRouterModelName('groq/llama-3.1-8b-instant')).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(resolveOpenRouterModelName('modelo-desconhecido')).toBe(DEFAULT_OPENROUTER_MODEL);
  });

  it('OPENROUTER_MODEL substitui o padrão dos aliases lógicos e de nomes sem fornecedor', () => {
    vi.stubEnv('OPENROUTER_MODEL', '  openai/gpt-oss-120b:free  ');
    expect(resolveOpenRouterModelName('local-llama3')).toBe('openai/gpt-oss-120b:free');
    expect(resolveOpenRouterModelName('local-llama3-fast')).toBe('openai/gpt-oss-120b:free');
    expect(resolveOpenRouterModelName('modelo-desconhecido')).toBe('openai/gpt-oss-120b:free');
  });

  it('OPENROUTER_MODEL vazio é ignorado', () => {
    vi.stubEnv('OPENROUTER_MODEL', '   ');
    expect(resolveOpenRouterModelName('local-llama3')).toBe(DEFAULT_OPENROUTER_MODEL);
  });
});

describe('fallback Groq 429 → OpenRouter', () => {
  beforeEach(async () => {
    for (const key of PROVIDER_ENV_KEYS) vi.stubEnv(key, undefined);
    await __resetCircuitBreakerForTests();
    __resetLatencyCacheForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    __resetLatencyCacheForTests();
  });

  it('o adapter do OpenRouter envia o id mapeado, não o alias interno', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-unit-test-key');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        model: 'openai/gpt-oss-120b',
        choices: [{ message: { content: 'ok' } }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await openrouterProvider.chatCompletion({
      messages: [{ role: 'user', content: 'Oi' }],
      temperature: 0.2,
      agentContext: 'unit:openrouter',
      resolvedModel: 'local-llama3',
      timeoutMs: 5_000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(OPENROUTER_URL);
    expect(sentModel(fetchMock.mock.calls[0])).toBe('openai/gpt-oss-120b');
  });

  it('com o Groq em 429 (cota diária), a chamada termina no OpenRouter com id válido', async () => {
    vi.useFakeTimers();
    vi.stubEnv('GROQ_API_KEY', 'gsk_unit_test_key');
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-unit-test-key');

    const fetchMock = vi.fn(async (url: string) => {
      if (url === GROQ_URL) return groqDailyQuotaResponse();
      if (url === OPENROUTER_URL) {
        return jsonResponse({
          model: 'openai/gpt-oss-120b',
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { total_tokens: 10, prompt_tokens: 6, completion_tokens: 4 },
        });
      }
      throw new Error(`URL inesperada no teste: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = getAiModel('local-llama3', 0.2, 'unit:openrouter-fallback').invoke([
      new SystemMessage('Regra'),
      new HumanMessage('Pedido'),
    ]);
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result.content).toBe('{"ok":true}');

    const urls = fetchMock.mock.calls.map((call) => call[0]);
    // Groq continua sendo tentado primeiro.
    expect(urls[0]).toBe(GROQ_URL);
    const openrouterCalls = fetchMock.mock.calls.filter((call) => call[0] === OPENROUTER_URL);
    expect(openrouterCalls).toHaveLength(1);
    expect(sentModel(openrouterCalls[0])).toBe('openai/gpt-oss-120b');
    expect(urls.indexOf(OPENROUTER_URL)).toBeGreaterThan(urls.lastIndexOf(GROQ_URL));
  });

  it('respeita OPENROUTER_MODEL no fallback', async () => {
    vi.useFakeTimers();
    vi.stubEnv('GROQ_API_KEY', 'gsk_unit_test_key');
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-unit-test-key');
    vi.stubEnv('OPENROUTER_MODEL', 'openai/gpt-oss-20b');

    const fetchMock = vi.fn(async (url: string) =>
      url === GROQ_URL
        ? groqDailyQuotaResponse()
        : jsonResponse({
            model: 'openai/gpt-oss-20b',
            choices: [{ message: { content: 'resposta' } }],
          }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const pending = getAiModel('local-llama3-fast', 0.1, 'unit:openrouter-override').invoke([
      new HumanMessage('Pedido'),
    ]);
    await vi.runAllTimersAsync();
    await pending;

    const openrouterCalls = fetchMock.mock.calls.filter((call) => call[0] === OPENROUTER_URL);
    expect(openrouterCalls).toHaveLength(1);
    expect(sentModel(openrouterCalls[0])).toBe('openai/gpt-oss-20b');
  });
});
