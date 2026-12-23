import { afterEach, describe, expect, it, vi } from 'vitest';
import { transcribeAudioWithWhisper } from '../whisperTranscription.service.js';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENAI_API_KEY;
});

describe('whisperTranscription.service', () => {
  it('chama o provedor com timeout (AbortSignal) e normaliza timestamps/duração inválidos', async () => {
    process.env.OPENAI_API_KEY = 'sk-test';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        text: 'olá mundo',
        duration: Number.NaN,
        segments: [
          { start: 5, end: 3, text: ' invertido ' },
          { start: Number.POSITIVE_INFINITY, end: 9, text: 'sem início' },
          { start: 10, end: 12, text: '   ' },
          { start: 12, end: 14, text: 'ok' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await transcribeAudioWithWhisper(Buffer.from('audio'), 'audio/webm');

    const init = fetchMock.mock.calls[0][1] as { signal?: unknown };
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(result.durationSeconds).toBe(0);
    expect(result.segments).toEqual([
      { start: 5, end: 5, text: 'invertido' },
      { start: 0, end: 9, text: 'sem início' },
      { start: 12, end: 14, text: 'ok' },
    ]);
  });

  it('sem OPENAI_API_KEY falha explícito sem chamar o provedor', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(transcribeAudioWithWhisper(Buffer.from('audio'), 'audio/webm')).rejects.toThrow(
      'OPENAI_API_KEY não configurada',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
