/**
 * Cloudflare Workers AI como reserva do OpenRouter: Groq 429 (cota diária) → OpenRouter falha →
 * Workers AI responde, com um id de modelo `@cf/...` válido e o endpoint compatível com OpenAI da
 * conta. Sem rede: `fetch` é mockado.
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
import { DEFAULT_CLOUDFLARE_MODEL, resolveCloudflareModelName } from '../model-routing.js';
import {
  buildCloudflareChatUrl,
  CLOUDFLARE_DEFAULT_MAX_TOKENS,
  cloudflareProvider,
} from '../providers/cloudflare.provider.js';

const PROVIDER_ENV_KEYS = [
  'GROQ_API_KEY',
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_AI_MODEL',
  'VLLM_API_URL',
  'VLLM_BASE_URL',
  'VLLM_API_KEY',
  'OLLAMA_BASE_URL',
  'OLLAMA_API_KEY',
  'LITELLM_URL',
  'LITELLM_KEY',
] as const;

const ACCOUNT_ID = 'acc0unt1d';
const CF_TOKEN = 'cf-unit-test-token';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const CLOUDFLARE_URL = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/ai/v1/chat/completions`;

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

function sentBody(call: unknown[]): Record<string, unknown> {
  const init = call[1] as RequestInit;
  return JSON.parse(String(init.body));
}

describe('resolveCloudflareModelName', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('mapeia os aliases internos para modelos de texto da Workers AI', () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', undefined);
    expect(DEFAULT_CLOUDFLARE_MODEL).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    expect(resolveCloudflareModelName('local-llama3')).toBe(DEFAULT_CLOUDFLARE_MODEL);
    expect(resolveCloudflareModelName('claude-sonnet')).toBe(DEFAULT_CLOUDFLARE_MODEL);
    expect(resolveCloudflareModelName('local-llama3-fast')).toBe('@cf/meta/llama-3.1-8b-instruct');
    expect(resolveCloudflareModelName('gpt-4o-mini')).toBe('@cf/meta/llama-3.1-8b-instruct');
  });

  it('ids de outros provedores e nomes desconhecidos caem no padrão', () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', undefined);
    expect(resolveCloudflareModelName('openai/gpt-oss-120b')).toBe(DEFAULT_CLOUDFLARE_MODEL);
    expect(resolveCloudflareModelName('openrouter/auto')).toBe(DEFAULT_CLOUDFLARE_MODEL);
    expect(resolveCloudflareModelName('qwen-coder')).toBe(DEFAULT_CLOUDFLARE_MODEL);
    expect(resolveCloudflareModelName('modelo-desconhecido')).toBe(DEFAULT_CLOUDFLARE_MODEL);
  });

  it('ids nativos @cf/@hf passam direto, mesmo com override', () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '@cf/meta/llama-3.1-8b-instruct');
    expect(resolveCloudflareModelName('@cf/qwen/modelo-x')).toBe('@cf/qwen/modelo-x');
    expect(resolveCloudflareModelName('@hf/nousresearch/hermes-2-pro-mistral-7b')).toBe(
      '@hf/nousresearch/hermes-2-pro-mistral-7b',
    );
  });

  it('CLOUDFLARE_AI_MODEL substitui o modelo dos demais nomes; vazio é ignorado', () => {
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '  @cf/meta/llama-3.1-8b-instruct  ');
    expect(resolveCloudflareModelName('local-llama3')).toBe('@cf/meta/llama-3.1-8b-instruct');
    expect(resolveCloudflareModelName('openai/gpt-oss-120b')).toBe(
      '@cf/meta/llama-3.1-8b-instruct',
    );
    vi.stubEnv('CLOUDFLARE_AI_MODEL', '   ');
    expect(resolveCloudflareModelName('local-llama3')).toBe(DEFAULT_CLOUDFLARE_MODEL);
  });
});

describe('cloudflareProvider', () => {
  beforeEach(async () => {
    for (const key of PROVIDER_ENV_KEYS) vi.stubEnv(key, undefined);
    await __resetCircuitBreakerForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('só fica configurado com o token e o account id', () => {
    expect(cloudflareProvider.isConfigured()).toBe(false);
    vi.stubEnv('CLOUDFLARE_API_TOKEN', CF_TOKEN);
    expect(cloudflareProvider.isConfigured()).toBe(false);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '   ');
    expect(cloudflareProvider.isConfigured()).toBe(false);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ACCOUNT_ID);
    expect(cloudflareProvider.isConfigured()).toBe(true);
    vi.stubEnv('CLOUDFLARE_API_TOKEN', undefined);
    expect(cloudflareProvider.isConfigured()).toBe(false);
  });

  it('chama o endpoint compatível com OpenAI da conta com Bearer, id @cf e max_tokens', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', CF_TOKEN);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ACCOUNT_ID);
    expect(buildCloudflareChatUrl(ACCOUNT_ID)).toBe(CLOUDFLARE_URL);

    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        model: DEFAULT_CLOUDFLARE_MODEL,
        choices: [{ message: { content: 'ok' } }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await cloudflareProvider.chatCompletion({
      messages: [{ role: 'user', content: 'Oi' }],
      temperature: 0.2,
      agentContext: 'unit:cloudflare',
      resolvedModel: 'local-llama3',
      timeoutMs: 5_000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(CLOUDFLARE_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${CF_TOKEN}`);
    const body = sentBody(fetchMock.mock.calls[0]);
    expect(body.model).toBe(DEFAULT_CLOUDFLARE_MODEL);
    expect(body.max_tokens).toBe(CLOUDFLARE_DEFAULT_MAX_TOKENS);
    // agentContext não vai para provedor externo.
    expect(body).not.toHaveProperty('user');
    expect(body).not.toHaveProperty('metadata');
  });
});

describe('fallback Groq 429 → OpenRouter falha → Cloudflare Workers AI', () => {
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

  it('a chamada termina na Workers AI, depois do Groq e do OpenRouter', async () => {
    vi.useFakeTimers();
    vi.stubEnv('GROQ_API_KEY', 'gsk_unit_test_key');
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-unit-test-key');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', CF_TOKEN);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ACCOUNT_ID);

    const fetchMock = vi.fn(async (url: string) => {
      if (url === GROQ_URL) return groqDailyQuotaResponse();
      if (url === OPENROUTER_URL) {
        return jsonResponse({ error: { message: 'Insufficient credits' } }, 402);
      }
      if (url === CLOUDFLARE_URL) {
        return jsonResponse({
          model: DEFAULT_CLOUDFLARE_MODEL,
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { total_tokens: 10, prompt_tokens: 6, completion_tokens: 4 },
        });
      }
      throw new Error(`URL inesperada no teste: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = getAiModel('local-llama3', 0.2, 'unit:cloudflare-fallback').invoke([
      new SystemMessage('Regra'),
      new HumanMessage('Pedido'),
    ]);
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result.content).toBe('{"ok":true}');

    const urls = fetchMock.mock.calls.map((call) => call[0]);
    expect(urls[0]).toBe(GROQ_URL);
    expect(urls).toContain(OPENROUTER_URL);
    expect(urls.indexOf(OPENROUTER_URL)).toBeGreaterThan(urls.lastIndexOf(GROQ_URL));
    expect(urls.indexOf(CLOUDFLARE_URL)).toBeGreaterThan(urls.lastIndexOf(OPENROUTER_URL));

    const cloudflareCalls = fetchMock.mock.calls.filter((call) => call[0] === CLOUDFLARE_URL);
    expect(cloudflareCalls).toHaveLength(1);
    expect(sentBody(cloudflareCalls[0]).model).toBe(DEFAULT_CLOUDFLARE_MODEL);
  });

  it('se todos falharem, o erro agregado nomeia a Cloudflare Workers AI sem vazar o token', async () => {
    vi.useFakeTimers();
    vi.stubEnv('GROQ_API_KEY', 'gsk_unit_test_key');
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-unit-test-key');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', CF_TOKEN);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ACCOUNT_ID);

    const fetchMock = vi.fn(async (url: string) => {
      if (url === GROQ_URL) return groqDailyQuotaResponse();
      if (url === OPENROUTER_URL) {
        return jsonResponse({ error: { message: 'Insufficient credits' } }, 402);
      }
      return jsonResponse({ errors: [{ message: 'Authentication error' }] }, 401);
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = getAiModel('local-llama3', 0.2, 'unit:cloudflare-exhausted')
      .invoke([new HumanMessage('Pedido')])
      .catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    const error = (await pending) as Error;

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('Cloudflare Workers AI');
    expect(error.message).not.toContain(CF_TOKEN);
  });
});
