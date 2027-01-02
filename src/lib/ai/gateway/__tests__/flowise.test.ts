/**
 * C38 — Flowise Prediction API: contrato real ({question,history} -> {text}),
 * fail-closed sem chatflowId/URL/tools e sem usage fabricado.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFlowiseRequest,
  parseFlowiseChatflowId,
  requestFlowisePrediction,
} from '../providers/flowise.js';

const BASE = {
  baseUrl: 'http://flowise.test:3008/',
  resolvedModel: 'flowise/chatflow-123',
  messages: [{ role: 'user' as const, content: 'Qual o próximo passo?' }],
  timeoutMs: 5_000,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Flowise (C38)', () => {
  it('POST /api/v1/prediction/<chatflowId> com {question} e normaliza {text}', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ text: 'Ligar hoje.' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await requestFlowisePrediction({ ...BASE, apiKey: 'chave-real-de-teste' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://flowise.test:3008/api/v1/prediction/chatflow-123');
    expect(JSON.parse(String(init.body))).toEqual({ question: 'Qual o próximo passo?' });
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer chave-real-de-teste',
    );
    expect(result.choices?.[0]?.message?.content).toBe('Ligar hoje.');
    expect(result.model).toBe('flowise/chatflow-123');
    expect(result.usage).toBeUndefined();
  });

  it('histórico user/assistant vira userMessage/apiMessage; system prefixa a pergunta', () => {
    const built = buildFlowiseRequest([
      { role: 'system', content: 'Seja direto.' },
      { role: 'user', content: 'Oi' },
      { role: 'assistant', content: 'Olá!' },
      { role: 'user', content: 'E agora?' },
    ]);
    expect(built.question).toBe('Seja direto.\n\nE agora?');
    expect(built.history).toEqual([
      { role: 'userMessage', content: 'Oi' },
      { role: 'apiMessage', content: 'Olá!' },
    ]);
  });

  it('fail-closed: sem chatflowId, sem URL, com tools ou sem pergunta', async () => {
    expect(() => parseFlowiseChatflowId('flowise/')).toThrow(/chatflowId/);
    expect(() => parseFlowiseChatflowId('flowise/a/b')).toThrow(/chatflowId/);
    await expect(requestFlowisePrediction({ ...BASE, baseUrl: undefined })).rejects.toThrow(
      /FLOWISE_URL/,
    );
    await expect(requestFlowisePrediction({ ...BASE, hasTools: true })).rejects.toThrow(
      /tool calling/,
    );
    expect(() => buildFlowiseRequest([{ role: 'assistant', content: 'oi' }])).toThrow(
      /pergunta/,
    );
    expect(() =>
      buildFlowiseRequest([
        { role: 'tool', content: 'resultado' },
        { role: 'user', content: 'oi' },
      ]),
    ).toThrow(/ferramenta/);
  });

  it('erro HTTP e resposta fora do contrato são visíveis, nunca sucesso fake', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ message: 'nope' }, 401)));
    await expect(requestFlowisePrediction(BASE)).rejects.toThrow(/HTTP 401/);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'x' } }] })),
    );
    await expect(requestFlowisePrediction(BASE)).rejects.toThrow(/fora do contrato/);
  });

  it('chave placeholder do .env.example nunca é enviada como Authorization', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ text: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);
    await requestFlowisePrediction({ ...BASE, apiKey: 'change-this-flowise-secret' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});
