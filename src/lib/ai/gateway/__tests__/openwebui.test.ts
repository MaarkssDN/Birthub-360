/**
 * C38 (continuação) — OpenWebUI: contrato real (POST /api/chat/completions,
 * modelId puro, Bearer com API key), fail-closed sem modelId/URL/mensagens e
 * sem usage fabricado.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseOpenWebUiModelId,
  requestOpenWebUiChatCompletion,
} from '../providers/openwebui.js';

const BASE = {
  baseUrl: 'http://openwebui.test:3009/',
  resolvedModel: 'openwebui/llama3.1:8b',
  messages: [{ role: 'user' as const, content: 'Qual o próximo passo?' }],
  temperature: 0.7,
  timeoutMs: 5_000,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('OpenWebUI (C38 continuação)', () => {
  it('POST /api/chat/completions com modelId puro (sem prefixo) e normaliza choices', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ model: 'llama3.1:8b', choices: [{ message: { content: 'Ligar hoje.' } }] }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const result = await requestOpenWebUiChatCompletion({ ...BASE, apiKey: 'sk-chave-real-teste' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://openwebui.test:3009/api/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('llama3.1:8b');
    expect(body.messages).toEqual(BASE.messages);
    expect(body.stream).toBe(false);
    expect(body.user).toBeUndefined();
    expect(body.metadata).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-chave-real-teste');
    expect(result.choices?.[0]?.message?.content).toBe('Ligar hoje.');
    expect(result.usage).toBeUndefined();
  });

  it('usage só é repassado quando a instância reporta números reais', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          choices: [{ message: { content: 'ok' } }],
          usage: { total_tokens: 12, prompt_tokens: 5, completion_tokens: 7 },
        }),
      ),
    );
    const result = await requestOpenWebUiChatCompletion(BASE);
    expect(result.usage).toEqual({ total_tokens: 12, prompt_tokens: 5, completion_tokens: 7 });
  });

  it('fail-closed: sem modelId, sem URL explícita ou sem mensagens', async () => {
    expect(() => parseOpenWebUiModelId('openwebui/')).toThrow(/modelId/);
    expect(() => parseOpenWebUiModelId('openwebui/com espaço')).toThrow(/modelId/);
    expect(parseOpenWebUiModelId('openwebui/org/modelo:v2')).toBe('org/modelo:v2');
    await expect(requestOpenWebUiChatCompletion({ ...BASE, baseUrl: undefined })).rejects.toThrow(
      /OPENWEBUI_URL/,
    );
    await expect(requestOpenWebUiChatCompletion({ ...BASE, baseUrl: '  ' })).rejects.toThrow(
      /OPENWEBUI_URL/,
    );
    await expect(requestOpenWebUiChatCompletion({ ...BASE, messages: [] })).rejects.toThrow(
      /mensagem/,
    );
  });

  it('erro HTTP e resposta fora do contrato são visíveis, nunca sucesso fake', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ detail: 'nope' }, 401)));
    await expect(requestOpenWebUiChatCompletion(BASE)).rejects.toThrow(/HTTP 401/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ text: 'formato Flowise' })));
    await expect(requestOpenWebUiChatCompletion(BASE)).rejects.toThrow(/fora do contrato/);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: '  ' } }] })),
    );
    await expect(requestOpenWebUiChatCompletion(BASE)).rejects.toThrow(/fora do contrato/);
  });

  it('placeholder do .env.example e chave vazia nunca vão como Authorization', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () =>
        jsonResponse({ choices: [{ message: { content: 'ok' } }] }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await requestOpenWebUiChatCompletion({ ...BASE, apiKey: 'change-this-openwebui-secret' });
    await requestOpenWebUiChatCompletion({ ...BASE, apiKey: '' });
    for (const call of fetchMock.mock.calls) {
      const [, init] = call as [string, RequestInit];
      expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    }
  });

  it('tools são repassadas no formato OpenAI-compatível', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                { id: '1', type: 'function', function: { name: 'buscar', arguments: '{}' } },
              ],
            },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const tools = [
      {
        type: 'function' as const,
        function: { name: 'buscar', description: 'busca', parameters: { type: 'object' } },
      },
    ];
    const result = await requestOpenWebUiChatCompletion({ ...BASE, tools });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.tools).toEqual(tools);
    expect(body.tool_choice).toBe('auto');
    expect(result.choices?.[0]?.message?.tool_calls?.[0]?.function.name).toBe('buscar');
  });
});
