import { describe, expect, it, vi } from 'vitest';
import { RealtimeTranscriptionService } from '../realtimeTranscription.service';

/** PRNG determinístico (seed fixa) — fixtures 100% sintéticas, sem voz real. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = 320; // frame de 20ms a 16kHz
const silence = () => new Float32Array(N);
const noise = (amplitude: number, seed: number) => {
  const rand = mulberry32(seed);
  return Float32Array.from({ length: N }, () => (rand() * 2 - 1) * amplitude);
};
const speechLike = (seed: number) => noise(0.95, seed);

describe('RealtimeTranscriptionService — gate VAD antes do STT (lote 2 P1)', () => {
  it('gate desligado (default) preserva comportamento: todos os frames passam', async () => {
    const svc = new RealtimeTranscriptionService();
    const frames = [silence(), speechLike(1), silence()];
    const result = await svc.filterSpeechFrames(frames, 16000, { env: {} });
    expect(result.gateEnabled).toBe(false);
    expect(result.speechFrames).toHaveLength(3);
    expect(result.droppedFrames).toBe(0);
  });

  it('gate ligado descarta silêncio/ruído e mantém fala sintética', async () => {
    const svc = new RealtimeTranscriptionService();
    const frames = [
      silence(),
      noise(0.1, 42),
      speechLike(7),
      speechLike(8),
      silence(),
      noise(0.1, 43),
    ];
    const result = await svc.filterSpeechFrames(frames, 16000, { enabled: true });
    expect(result.gateEnabled).toBe(true);
    expect(result.speechFrames).toHaveLength(2);
    expect(result.droppedFrames).toBe(4);
  });

  it('integração: STT só recebe frames de fala (fixture 90% silêncio reduz >=80%)', async () => {
    const svc = new RealtimeTranscriptionService();
    const frames = [
      ...Array.from({ length: 90 }, () => silence()),
      ...Array.from({ length: 10 }, (_, i) => speechLike(100 + i)),
    ];
    const stt = vi.fn(async (speech: Float32Array[]) => `frames:${speech.length}`);
    const out = await svc.transcribeFrames('org-sintetica', frames, 16000, stt, {
      enabled: true,
    });
    expect(stt).toHaveBeenCalledTimes(1);
    expect(stt.mock.calls[0][0]).toHaveLength(10);
    expect(out.gate.droppedFrames).toBe(90);
    expect(out.sanitizedText).toContain('frames:10');
  });

  it('integração: fixture 50% silêncio reduz ~50% (número real, sem mascarar)', async () => {
    const svc = new RealtimeTranscriptionService();
    const frames = [
      ...Array.from({ length: 50 }, () => silence()),
      ...Array.from({ length: 50 }, (_, i) => speechLike(200 + i)),
    ];
    const result = await svc.filterSpeechFrames(frames, 16000, { enabled: true });
    expect(result.speechFrames).toHaveLength(50);
    expect(result.droppedFrames).toBe(50);
  });

  it('sem fala alguma: STT nem é chamado', async () => {
    const svc = new RealtimeTranscriptionService();
    const stt = vi.fn(async () => 'não deveria chamar');
    const out = await svc.transcribeFrames(
      'org-sintetica',
      [silence(), noise(0.1, 1)],
      8000,
      stt,
      { enabled: true },
    );
    expect(stt).not.toHaveBeenCalled();
    expect(out.sanitizedText).toBe('');
    expect(out.gate.droppedFrames).toBe(2);
  });

  it('flag por env: VOICE_VAD_GATE=on liga, qualquer outro valor mantém desligado', async () => {
    const svc = new RealtimeTranscriptionService();
    const frames = [silence(), speechLike(3)];
    const on = await svc.filterSpeechFrames(frames, 16000, {
      env: { VOICE_VAD_GATE: 'on' },
    });
    expect(on.speechFrames).toHaveLength(1);
    const off = await svc.filterSpeechFrames(frames, 16000, {
      env: { VOICE_VAD_GATE: 'off' },
    });
    expect(off.speechFrames).toHaveLength(2);
  });
});
