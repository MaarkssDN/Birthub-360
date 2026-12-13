import { afterEach, describe, expect, it, vi } from 'vitest';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../lib/api.js', () => ({
  api: { get, post },
  resolveApiUrl: (endpoint: string) => `http://localhost${endpoint}`,
}));

import { voiceHubApi } from './voiceHub.api.js';

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('voiceHubApi — payload malformado nunca vira sucesso fabricado (Fatia A)', () => {
  it('callLead sem status na resposta lança erro explícito, não {status: accepted}', async () => {
    post.mockResolvedValue({});
    await expect(voiceHubApi.callLead('lead_1')).rejects.toThrow(/Resposta inesperada/);
  });

  it('callLead com status real devolve o resultado', async () => {
    post.mockResolvedValue({ data: { status: 'queued', callSid: 'CA1' } });
    await expect(voiceHubApi.callLead('lead_1')).resolves.toEqual({
      status: 'queued',
      callSid: 'CA1',
    });
  });

  it('getConnections com payload inesperado lança, não []', async () => {
    get.mockResolvedValue({ unexpected: true });
    await expect(voiceHubApi.getConnections()).rejects.toThrow(/Resposta inesperada/);
  });

  it('getVoiceCalls sem calls[] lança, não lista vazia', async () => {
    get.mockResolvedValue({ data: {} });
    await expect(voiceHubApi.getVoiceCalls()).rejects.toThrow(/Resposta inesperada/);
  });

  it('getVoiceCall sem id lança, não cast cego', async () => {
    get.mockResolvedValue({ data: { outcome: 'answered' } });
    await expect(voiceHubApi.getVoiceCall('x')).rejects.toThrow(/Resposta inesperada/);
  });
});

describe('getVoiceModuleAvailability — 3 estados medidos', () => {
  const stubFetch = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })),
    );

  it('503 MODULE_NOT_READY = not-ready com motivo do backend', async () => {
    stubFetch(503, {
      success: false,
      code: 'MODULE_NOT_READY',
      module: 'voice-hub',
      error: 'Módulo indisponível.',
    });
    await expect(voiceHubApi.getVoiceModuleAvailability()).resolves.toEqual({
      state: 'not-ready',
      reason: 'Módulo indisponível.',
    });
  });

  it('2xx = ready', async () => {
    stubFetch(200, { success: true, data: {} });
    await expect(voiceHubApi.getVoiceModuleAvailability()).resolves.toEqual({ state: 'ready' });
  });

  it('outro HTTP = unknown, nunca ready presumido', async () => {
    stubFetch(404, { error: 'not found' });
    const result = await voiceHubApi.getVoiceModuleAvailability();
    expect(result.state).toBe('unknown');
  });

  it('falha de rede = unknown', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const result = await voiceHubApi.getVoiceModuleAvailability();
    expect(result.state).toBe('unknown');
  });
});
