import { describe, expect, it, vi } from 'vitest';
import { diarizeStereoAudioChannels } from '../whisper.worker.js';

const baseInput = {
  callId: 'call-1',
  tenantId: 'tenant-1',
  sampleRate: 16000,
  agentChannelSamples: new Float32Array([0.1]),
  customerChannelSamples: new Float32Array([0.2]),
};

describe('diarizeStereoAudioChannels', () => {
  it('normaliza timestamps inválidos e omite confidence fora de [0,1]', async () => {
    const transcriber = {
      transcribeMonoChannel: vi.fn(async ({ channelIndex }: { channelIndex: 0 | 1 }) =>
        channelIndex === 0
          ? [
              { startSec: 5, endSec: 3, text: ' invertido ', confidence: 1.7 },
              { startSec: Number.NaN, endSec: 2, text: 'sem início', confidence: 0.9 },
            ]
          : [{ startSec: 1, endSec: 4, text: 'cliente', confidence: Number.NaN }],
      ),
    };

    const utterances = await diarizeStereoAudioChannels(baseInput, transcriber);

    expect(utterances).toEqual([
      {
        speaker: 'AGENT',
        channelIndex: 0,
        startSec: 0,
        endSec: 2,
        text: 'sem início',
        confidence: 0.9,
      },
      { speaker: 'CUSTOMER', channelIndex: 1, startSec: 1, endSec: 4, text: 'cliente' },
      { speaker: 'AGENT', channelIndex: 0, startSec: 5, endSec: 5, text: 'invertido' },
    ]);
  });

  it('canal vazio não chama o transcritor', async () => {
    const transcriber = {
      transcribeMonoChannel: vi.fn(async () => [{ startSec: 0, endSec: 1, text: 'oi' }]),
    };

    const utterances = await diarizeStereoAudioChannels(
      { ...baseInput, customerChannelSamples: new Float32Array(0) },
      transcriber,
    );

    expect(transcriber.transcribeMonoChannel).toHaveBeenCalledTimes(1);
    expect(utterances).toHaveLength(1);
    expect(utterances[0].speaker).toBe('AGENT');
  });

  it('rejeita sampleRate inválido sem chamar o transcritor', async () => {
    const transcriber = { transcribeMonoChannel: vi.fn(async () => []) };

    await expect(
      diarizeStereoAudioChannels({ ...baseInput, sampleRate: 0 }, transcriber),
    ).rejects.toThrow('sampleRate');
    expect(transcriber.transcribeMonoChannel).not.toHaveBeenCalled();
  });
});
