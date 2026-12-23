import { beforeEach, describe, expect, it, vi } from 'vitest';

// H70 DSP-H70-GATEWAY-STUDIO-KINDS-SIGNAL-20261218: os wrappers do toolkit
// (src/lib/ai/features.ts, despachados por POST /toolkit/execute) chamavam getAiModel sem
// signal/deadline — cliente desconectado seguia gastando tokens, e o reparo JSON de
// callModelJson rodava mesmo após abort do chamador.

const { invokeMock, getAiModelMock } = vi.hoisted(() => {
  const invokeMock = vi.fn();
  return { invokeMock, getAiModelMock: vi.fn(() => ({ invoke: invokeMock })) };
});

vi.mock('../gateway.js', () => ({ getAiModel: getAiModelMock }));
vi.mock('../../../features/intelligence/services/guardrails.service.js', () => ({
  minimizePii: (text: string) => ({ text, applied: [] }),
  rehydratePii: (text: string) => text,
}));

import { analyzeSentiment, generateEmailDraft, summarizeLead } from '../features.js';

describe('features (toolkit) signal/deadline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAiModelMock.mockImplementation(() => ({ invoke: invokeMock }));
  });

  it('wrapper de texto entrega signal/deadline ao getAiModel', async () => {
    invokeMock.mockResolvedValueOnce({ content: 'resumo' });
    const controller = new AbortController();
    const options = { signal: controller.signal, deadlineMs: 5_000 };

    await summarizeLead('dados do lead', [], options);

    expect(getAiModelMock).toHaveBeenCalledWith('local-llama3', 0.7, 'system', options);
  });

  it('generateEmailDraft entrega signal/deadline (options após organizationId)', async () => {
    invokeMock.mockResolvedValueOnce({ content: 'e-mail' });
    const controller = new AbortController();
    const options = { signal: controller.signal, deadlineMs: 6_000 };

    await generateEmailDraft('contexto', 'objetivo', [], undefined, options);

    expect(getAiModelMock).toHaveBeenCalledWith('local-llama3', 0.7, 'system', options);
  });

  it('wrapper JSON entrega signal/deadline e NÃO roda reparo após abort do chamador', async () => {
    const controller = new AbortController();
    invokeMock.mockImplementationOnce(async () => {
      controller.abort();
      return { content: 'isto não é JSON' };
    });
    const options = { signal: controller.signal, deadlineMs: 5_000 };

    await expect(analyzeSentiment('texto', [], options)).rejects.toThrow();
    expect(getAiModelMock).toHaveBeenCalledWith('local-llama3-fast', 0.7, 'system', options);
    // Sem a segunda chamada de reparo: o cliente já desconectou.
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it('sem options, comportamento anterior preservado (getAiModel sem options)', async () => {
    invokeMock.mockResolvedValueOnce({ content: 'resumo' });

    await summarizeLead('dados do lead');

    expect(getAiModelMock).toHaveBeenCalledWith('local-llama3', 0.7, 'system', undefined);
  });
});
