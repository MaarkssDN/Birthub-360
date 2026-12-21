import { describe, expect, it, vi } from 'vitest';
import {
  createVadEngine,
  EnergyVadEngine,
  resolveVadEngineName,
  VadBargeInService,
} from '../vadBargeIn.service';
import { SileroVadEngine, SileroVadNotAvailableError } from '../sileroVad.service';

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

const frame = (samples: number[]) => Float32Array.from(samples);
const silence = (n: number) => new Float32Array(n);
const noise = (n: number, amplitude: number, seed = 42) => {
  const rand = mulberry32(seed);
  return frame(Array.from({ length: n }, () => (rand() * 2 - 1) * amplitude));
};
const tone440 = (n: number, sampleRate: number, amplitude = 0.3) =>
  frame(
    Array.from({ length: n }, (_, i) => amplitude * Math.sin((2 * Math.PI * 440 * i) / sampleRate)),
  );
/** "Fala" sintética: ruído modulado de alta energia (RMS >= 0,5). */
const speechLike = (n: number, seed = 7) => noise(n, 0.95, seed);

describe('VadBargeInService — regressão energy (limiar 0,65)', () => {
  it('dispara só acima de 0,65, como antes do lote 1', () => {
    const svc = new VadBargeInService();
    expect(svc.processAudioFrame(0.65)).toBe(false);
    expect(svc.processAudioFrame(0.66)).toBe(true);
    expect(svc.hasBargeInOccurred()).toBe(true);
    svc.reset();
    expect(svc.hasBargeInOccurred()).toBe(false);
  });
});

describe('EnergyVadEngine — fixtures sintéticas seed fixa', () => {
  it('silêncio, ruído baixo e tom 440Hz não disparam (8k/16k)', async () => {
    for (const sr of [8000, 16000] as const) {
      const engine = new EnergyVadEngine();
      const n = sr / 50; // frame de 20ms
      for (let i = 0; i < 50; i++) {
        expect(await engine.processFrame(silence(n), sr)).toBe(false);
        expect(await engine.processFrame(noise(n, 0.1, 42 + i), sr)).toBe(false);
        expect(await engine.processFrame(tone440(n, sr), sr)).toBe(false);
      }
    }
  });

  it('fala sintética de alta energia detecta com histerese', async () => {
    const engine = new EnergyVadEngine();
    expect(await engine.processFrame(speechLike(320), 16000)).toBe(true);
    // histerese: energia intermediária mantém estado; silêncio sai
    expect(await engine.processFrame(noise(320, 0.7, 9), 16000)).toBe(true);
    expect(await engine.processFrame(silence(320), 16000)).toBe(false);
  });

  it('barge-in exige debounce de 2 frames consecutivos', async () => {
    const svc = new VadBargeInService();
    const engine = new EnergyVadEngine();
    expect(await svc.processVadFrame(engine, speechLike(320), 16000)).toBe(false);
    expect(await svc.processVadFrame(engine, speechLike(320, 8), 16000)).toBe(true);
    expect(svc.hasBargeInOccurred()).toBe(true);
  });
});

describe('flag VOICE_VAD e fallback silero sem §15', () => {
  it('default é energy; só silero explícito muda', () => {
    expect(resolveVadEngineName({})).toBe('energy');
    expect(resolveVadEngineName({ VOICE_VAD: 'silero' })).toBe('silero');
    expect(resolveVadEngineName({ VOICE_VAD: 'outro' })).toBe('energy');
  });

  it('silero falha explicitamente, sem download nem detecção fingida', async () => {
    await expect(new SileroVadEngine().processFrame(silence(320), 16000)).rejects.toBeInstanceOf(
      SileroVadNotAvailableError,
    );
  });

  it('fábrica silero faz fallback logado para energy', async () => {
    const log = vi.fn();
    const engine = createVadEngine('silero', log);
    expect(await engine.processFrame(silence(320), 16000)).toBe(false);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toContain('fallback para energy');
    expect(await engine.processFrame(speechLike(320), 16000)).toBe(true);
  });
});
