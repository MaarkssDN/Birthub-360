import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAIRealtimeProvider } from './OpenAIProvider.js';
import { VoiceboxProvider } from './VoiceboxProvider.js';
import { GeminiLiveProvider } from './GeminiProvider.js';
import { TwilioProvider } from './TwilioProvider.js';

describe('providers de voz/IA — fetch sempre com timeout (FIX-TIMEOUT-LLM-20261215)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('OpenAI process passa AbortSignal de timeout ao fetch', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'oi' } }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await new OpenAIRealtimeProvider().process('ola' as never);
    const init = fetchMock.mock.calls[0][1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('Voicebox checkHealth passa AbortSignal de timeout ao fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const provider = new VoiceboxProvider();
    await provider.initialize({});
    await expect(provider.checkHealth()).resolves.toBe(true);
    const init = fetchMock.mock.calls[0][1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('checkHealth sem fabricação (FIX-SERVICOS-2-20261215)', () => {
  it('Gemini sem credencial reporta unhealthy', async () => {
    const prev = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(new GeminiLiveProvider().checkHealth()).resolves.toBe(false);
    } finally {
      if (prev) process.env.GEMINI_API_KEY = prev;
    }
  });

  it('Gemini com credencial reporta healthy', async () => {
    const prev = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'x';
    try {
      await expect(new GeminiLiveProvider().checkHealth()).resolves.toBe(true);
    } finally {
      if (prev) process.env.GEMINI_API_KEY = prev;
      else delete process.env.GEMINI_API_KEY;
    }
  });

  it('Twilio sem stream conectado reporta unhealthy', async () => {
    await expect(new TwilioProvider().checkHealth()).resolves.toBe(false);
  });
});
