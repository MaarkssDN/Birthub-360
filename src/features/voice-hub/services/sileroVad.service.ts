/**
 * Silero VAD (61 Nando, lote 1 P1) — atrás da flag VOICE_VAD=silero.
 *
 * SEM dependência nova neste lote: `onnxruntime-node` e o modelo ONNX do
 * Silero exigem §15 aprovado antes de instalar (pacote Aurora 60). Até lá,
 * este engine falha explicitamente — nunca baixa modelo em runtime, nunca
 * finge detecção — e a fábrica em vadBargeIn.service.ts faz fallback
 * logado para o engine `energy`.
 */

export class SileroVadNotAvailableError extends Error {
  constructor() {
    super(
      'Silero VAD indisponível: onnxruntime-node/modelo ONNX aguardam §15 aprovado; use VOICE_VAD=energy',
    );
    this.name = 'SileroVadNotAvailableError';
  }
}

export class SileroVadEngine {
  readonly name = 'silero' as const;

  async processFrame(
    _frame: Float32Array,
    _sampleRate: 8000 | 16000,
  ): Promise<boolean> {
    throw new SileroVadNotAvailableError();
  }
}
