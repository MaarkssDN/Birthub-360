export interface WhisperChannelTranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
  confidence?: number;
}

export interface StereoAudioBufferInput {
  callId: string;
  tenantId: string;
  sampleRate: number;
  /** Canal 0 (Left): operador/atendente */
  agentChannelSamples: Float32Array;
  /** Canal 1 (Right): cliente/paciente */
  customerChannelSamples: Float32Array;
}

export interface DiarizedUtterance {
  speaker: 'AGENT' | 'CUSTOMER';
  channelIndex: 0 | 1;
  startSec: number;
  endSec: number;
  text: string;
  /**
   * Confiança reportada pelo transcritor; AUSENTE quando o motor não informa.
   * Nunca fabricar um valor default — consumidores (ex.: contrato STT do
   * Agente 63) propagam `undefined` em vez de um número inventado.
   */
  confidence?: number;
}

export interface WhisperChannelTranscriberPort {
  transcribeMonoChannel(params: {
    samples: Float32Array;
    sampleRate: number;
    channelIndex: 0 | 1;
  }): Promise<WhisperChannelTranscriptSegment[]>;
}

/**
 * Separa um buffer PCM estéreo intercalado [L0, R0, L1, R1, ...] em dois canais independentes
 * para impedir que falas simultâneas de atendente e cliente se sobreponham no STT.
 */
export function splitInterleavedStereoPcm(interleaved: Float32Array): {
  agentChannel: Float32Array;
  customerChannel: Float32Array;
} {
  if (interleaved.length % 2 !== 0) {
    throw new Error('Buffer PCM estéreo intercalado deve possuir número par de amostras.');
  }
  const frameCount = interleaved.length / 2;
  const agentChannel = new Float32Array(frameCount);
  const customerChannel = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    agentChannel[i] = interleaved[i * 2];
    customerChannel[i] = interleaved[i * 2 + 1];
  }

  return { agentChannel, customerChannel };
}

export async function diarizeStereoAudioChannels(
  input: StereoAudioBufferInput,
  transcriber: WhisperChannelTranscriberPort,
): Promise<DiarizedUtterance[]> {
  if (!input.tenantId?.trim() || !input.callId?.trim()) {
    throw new Error('tenantId e callId são obrigatórios no pipeline Whisper.');
  }
  if (!Number.isFinite(input.sampleRate) || input.sampleRate <= 0) {
    throw new Error('sampleRate deve ser um número finito maior que zero no pipeline Whisper.');
  }

  // Canal vazio não chama o transcritor: sem amostras não há fala e a chamada só custaria
  // tempo/cota do provedor.
  const transcribeIfPresent = (
    samples: Float32Array,
    channelIndex: 0 | 1,
  ): Promise<WhisperChannelTranscriptSegment[]> =>
    samples.length === 0
      ? Promise.resolve([])
      : transcriber.transcribeMonoChannel({ samples, sampleRate: input.sampleRate, channelIndex });

  const [agentSegments, customerSegments] = await Promise.all([
    transcribeIfPresent(input.agentChannelSamples, 0),
    transcribeIfPresent(input.customerChannelSamples, 1),
  ]);

  const utterances: DiarizedUtterance[] = [];

  const collect = (
    segments: WhisperChannelTranscriptSegment[],
    speaker: DiarizedUtterance['speaker'],
    channelIndex: 0 | 1,
  ): void => {
    for (const seg of segments) {
      if (typeof seg.text !== 'string') continue;
      const cleanText = seg.text.trim();
      if (!cleanText) continue;
      // Normaliza timestamps do motor: não-finito/negativo vira 0 e `endSec` nunca fica
      // antes de `startSec` (ordenação e consumidores assumem intervalo válido; NaN na
      // ordenação tornaria a sequência de falas indeterminada).
      const startSec = Number.isFinite(seg.startSec) && seg.startSec > 0 ? seg.startSec : 0;
      const endSec = Math.max(
        startSec,
        Number.isFinite(seg.endSec) && seg.endSec > 0 ? seg.endSec : 0,
      );
      // Confidence só propaga se for um valor válido em [0,1] — o contrato STT a jusante
      // rejeita fora disso; inválida é omitida (ausente), nunca fabricada nem clampada.
      const confidence =
        seg.confidence !== undefined &&
        Number.isFinite(seg.confidence) &&
        seg.confidence >= 0 &&
        seg.confidence <= 1
          ? seg.confidence
          : undefined;
      utterances.push({
        speaker,
        channelIndex,
        startSec,
        endSec,
        text: cleanText,
        ...(confidence !== undefined ? { confidence } : {}),
      });
    }
  };

  collect(agentSegments, 'AGENT', 0);
  collect(customerSegments, 'CUSTOMER', 1);

  utterances.sort((a, b) => a.startSec - b.startSec || a.channelIndex - b.channelIndex);
  return utterances;
}
