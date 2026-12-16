/**
 * Detecção de Voz Ativa (VAD) e Barge-in (Passo 58 / Agente 12)
 * Permite interrupção subsegundo do SDR autônomo ao detectar fala do interlocutor.
 *
 * Lote 1 P1 (61 Nando): interface VadEngine + engine `energy` (default,
 * comportamento preservado) atrás da flag VOICE_VAD=energy|silero. O engine
 * silero exige §15 (onnxruntime-node/modelo) — até lá falha explicitamente
 * e a fábrica faz fallback logado para `energy`. Sem PSTN, sem download
 * em runtime.
 */

import { SileroVadEngine } from './sileroVad.service';

export type VadSampleRate = 8000 | 16000;
export type VadEngineName = 'energy' | 'silero';

export interface VadEngine {
  readonly name: VadEngineName;
  processFrame(frame: Float32Array, sampleRate: VadSampleRate): Promise<boolean>;
}

/** Limiar histórico do barge-in por energia — não alterar sem regressão. */
export const ENERGY_BARGE_IN_THRESHOLD = 0.65;
/** Histerese do engine de frames: entra em fala >= 0,5 RMS, sai < 0,35. */
export const ENERGY_ENTER_RMS = 0.5;
export const ENERGY_EXIT_RMS = 0.35;
/** Frames consecutivos de fala exigidos para confirmar barge-in. */
export const BARGE_IN_DEBOUNCE_FRAMES = 2;

export function frameRms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / frame.length);
}

/**
 * Engine de energia sobre frames PCM float [-1, 1], com histerese.
 * Tom/ruído de baixa energia não disparam; fala sintética de alta energia sim.
 */
export class EnergyVadEngine implements VadEngine {
  readonly name = 'energy' as const;
  private speaking = false;

  async processFrame(frame: Float32Array, _sampleRate: VadSampleRate): Promise<boolean> {
    const rms = frameRms(frame);
    if (!this.speaking && rms >= ENERGY_ENTER_RMS) this.speaking = true;
    else if (this.speaking && rms < ENERGY_EXIT_RMS) this.speaking = false;
    return this.speaking;
  }

  reset(): void {
    this.speaking = false;
  }
}

export function resolveVadEngineName(
  env: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {},
): VadEngineName {
  return env.VOICE_VAD === 'silero' ? 'silero' : 'energy';
}

/**
 * Fábrica por flag. `silero` sem §15: erro explícito no primeiro frame,
 * fallback logado para `energy` — nunca silêncio, nunca detecção fingida.
 */
export function createVadEngine(
  name: VadEngineName = resolveVadEngineName(),
  log: (message: string) => void = (m) => console.warn(m),
): VadEngine {
  if (name === 'energy') return new EnergyVadEngine();
  const silero = new SileroVadEngine();
  const fallback = new EnergyVadEngine();
  let fellBack = false;
  return {
    name: 'silero',
    async processFrame(frame, sampleRate) {
      if (fellBack) return fallback.processFrame(frame, sampleRate);
      try {
        return await silero.processFrame(frame, sampleRate);
      } catch (err) {
        fellBack = true;
        log(
          `[vad] VOICE_VAD=silero indisponível (${err instanceof Error ? err.message : String(err)}); fallback para energy`,
        );
        return fallback.processFrame(frame, sampleRate);
      }
    },
  };
}

export class VadBargeInService {
  private isInterrupted = false;
  private consecutiveSpeechFrames = 0;

  public processAudioFrame(energyLevel: number, threshold = ENERGY_BARGE_IN_THRESHOLD): boolean {
    if (energyLevel > threshold) {
      this.isInterrupted = true;
      return true; // Barge-in acionado
    }
    return false;
  }

  /** Barge-in por engine de frames, com debounce de frames consecutivos. */
  public async processVadFrame(
    engine: VadEngine,
    frame: Float32Array,
    sampleRate: VadSampleRate,
  ): Promise<boolean> {
    const speech = await engine.processFrame(frame, sampleRate);
    this.consecutiveSpeechFrames = speech ? this.consecutiveSpeechFrames + 1 : 0;
    if (this.consecutiveSpeechFrames >= BARGE_IN_DEBOUNCE_FRAMES) {
      this.isInterrupted = true;
      return true;
    }
    return false;
  }

  public reset(): void {
    this.isInterrupted = false;
    this.consecutiveSpeechFrames = 0;
  }

  public hasBargeInOccurred(): boolean {
    return this.isInterrupted;
  }
}

export const vadBargeIn = new VadBargeInService();
