import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, getAiModelMock, logAiUsageMock } = vi.hoisted(() => {
  const invokeMock = vi.fn();
  return {
    invokeMock,
    getAiModelMock: vi.fn(() => ({ invoke: invokeMock })),
    logAiUsageMock: vi.fn(),
  };
});

vi.mock('../../../../../lib/ai/gateway.js', () => ({
  getAiModel: getAiModelMock,
  logAiUsage: logAiUsageMock,
  streamChatCompletion: vi.fn(),
}));

vi.mock('../../guardrails.service.js', () => ({
  redactAndTrackPiiLeak: vi.fn(async (text: string) => text),
  createStreamingRedactor: vi.fn(() => ({
    push: (chunk: string) => chunk,
    flush: async () => '',
  })),
}));

import { z } from 'zod';
import { invokeStructured, safeIdentifier, stripCodeFence } from '../shared.js';

function aiResult(content: string) {
  return {
    content,
    response_metadata: {
      model: 'local-llama3',
      tokenUsage: { totalTokens: 10, promptTokens: 5, completionTokens: 5 },
    },
  };
}

describe('studio/shared artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAiModelMock.mockImplementation(() => ({ invoke: invokeMock }));
  });

  it('remove cerca fullwidth/invisível sem tocar o conteúdo', () => {
    expect(stripCodeFence('｀｀｀ｐｙｔｈｏｎ\nprint(1)\n｀｀｀')).toBe('print(1)');
    expect(stripCodeFence('​```json\n{"a":1}\n```​')).toBe('{"a":1}');
    expect(stripCodeFence('texto ｐｕｒｏ')).toBe('texto ｐｕｒｏ');
  });

  it('safeIdentifier dobra fullwidth e remove invisível', () => {
    expect(safeIdentifier('Ａｇｅｎｔｅ Ｖｅｎｄａｓ')).toBe('Agente_Vendas');
    expect(safeIdentifier('Age​nte﻿')).toBe('Agente');
    expect(safeIdentifier('１２３Agent')).toBe('_123Agent');
    expect(safeIdentifier('​﻿')).toBe('GeneratedAgent');
  });

  it('invokeStructured aceita JSON com estrutura fullwidth sem reparo', async () => {
    const schema = z.object({ subject: z.string(), body: z.string() });
    invokeMock.mockResolvedValueOnce(
      aiResult('｀｀｀ｊｓｏｎ\n｛＂subject＂：＂Oi＂，＂body＂：＂Corpo＂｝\n｀｀｀'),
    );
    const result = await invokeStructured('prompt', 'studio:test', schema, '{}', 0.5);
    expect(result).toEqual({ subject: 'Oi', body: 'Corpo' });
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it('invokeStructured remove invisível das chaves sem inventar campo', async () => {
    const schema = z.object({ subject: z.string() });
    invokeMock.mockResolvedValueOnce(aiResult('{"sub​ject":"Oi"}'));
    const result = await invokeStructured('prompt', 'studio:test', schema, '{}', 0.5);
    expect(result).toEqual({ subject: 'Oi' });
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });
});
