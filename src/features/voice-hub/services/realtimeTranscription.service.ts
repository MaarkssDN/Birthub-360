/**
 * Transcrição de Áudio em Tempo Real com Mascaramento de PII em Voo (Passo 59 / Agente 12)
 *
 * Lote 2 P1 (61 Nando, dono do arquivo 63): consumidor real do VadEngine —
 * gate de frames antes do STT. Este serviço não tinha ponto de entrada de
 * frames (só mascarava texto já transcrito) nem chamador; o gate é o
 * adaptador puro que o caminho de STT (faster-whisper local, lote futuro)
 * consome: frames sem fala são descartados antes de chegar ao STT.
 * Atrás de flag: VOICE_VAD_GATE=on liga o descarte (default off = todos os
 * frames passam, comportamento preservado); VOICE_VAD=energy|silero escolhe
 * o engine (silero exige §15, fallback logado p/ energy). Sem PSTN.
 */

import { piiTokenizer } from '../../../lib/security/piiTokenizer.service.js';
import { createVadEngine, type VadEngine, type VadSampleRate } from './vadBargeIn.service';

export interface VadGateOptions {
  /** Default: env VOICE_VAD_GATE === 'on'. Off = nenhum frame descartado. */
  enabled?: boolean;
  /** Engine injetável p/ teste; default: fábrica por VOICE_VAD. */
  engine?: VadEngine;
  env?: Record<string, string | undefined>;
}

export interface VadGateResult {
  speechFrames: Float32Array[];
  totalFrames: number;
  droppedFrames: number;
  gateEnabled: boolean;
}

function resolveGateEnabled(options: VadGateOptions): boolean {
  if (options.enabled !== undefined) return options.enabled;
  const env =
    options.env ??
    (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ??
    {};
  return env.VOICE_VAD_GATE === 'on';
}

export class RealtimeTranscriptionService {
  public transcribeAndMask(
    organizationId: string,
    rawTranscript: string,
  ): {
    sanitizedText: string;
    hasPii: boolean;
  } {
    const { tokenizedText, tokensCount } = piiTokenizer.tokenize(organizationId, rawTranscript);
    return {
      sanitizedText: tokenizedText,
      hasPii: tokensCount > 0,
    };
  }

  /**
   * Descarta frames sem fala antes do STT. Gate desligado: devolve todos
   * os frames intactos (comportamento anterior preservado).
   */
  public async filterSpeechFrames(
    frames: Float32Array[],
    sampleRate: VadSampleRate,
    options: VadGateOptions = {},
  ): Promise<VadGateResult> {
    const gateEnabled = resolveGateEnabled(options);
    if (!gateEnabled) {
      return {
        speechFrames: frames,
        totalFrames: frames.length,
        droppedFrames: 0,
        gateEnabled,
      };
    }
    const engine = options.engine ?? createVadEngine();
    const speechFrames: Float32Array[] = [];
    for (const frame of frames) {
      if (await engine.processFrame(frame, sampleRate)) speechFrames.push(frame);
    }
    return {
      speechFrames,
      totalFrames: frames.length,
      droppedFrames: frames.length - speechFrames.length,
      gateEnabled,
    };
  }

  /**
   * Caminho completo: gate VAD -> STT injetado (só recebe frames de fala;
   * sem fala, STT nem é chamado) -> mascaramento de PII existente.
   */
  public async transcribeFrames(
    organizationId: string,
    frames: Float32Array[],
    sampleRate: VadSampleRate,
    stt: (speechFrames: Float32Array[], sampleRate: VadSampleRate) => Promise<string>,
    options: VadGateOptions = {},
  ): Promise<{ sanitizedText: string; hasPii: boolean; gate: VadGateResult }> {
    const gate = await this.filterSpeechFrames(frames, sampleRate, options);
    if (gate.speechFrames.length === 0) {
      return { sanitizedText: '', hasPii: false, gate };
    }
    const rawTranscript = await stt(gate.speechFrames, sampleRate);
    return { ...this.transcribeAndMask(organizationId, rawTranscript), gate };
  }
}

export const realtimeTranscription = new RealtimeTranscriptionService();
