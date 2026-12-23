/**
 * Adapter de transcrição (speech-to-text) — OpenAI Whisper, decisão explícita do usuário para esta
 * onda (reaproveita `OPENAI_API_KEY`, já configurada para o gateway de chat — mesmo padrão de
 * `src/lib/ai/gateway/providers/openai.provider.ts`: lê `process.env.OPENAI_API_KEY` direto, fora
 * do schema validado de `src/config/env.ts`, seguindo o padrão já existente dos outros provedores
 * de IA). NÃO passa pelo gateway de chat (`getAiModel()`) — Whisper não é chat completion, então
 * orçamento e custo são tratados à parte por quem chama (ver
 * `jobs/transcribeConversation.worker.ts`: `assertAiBudgetNotExceeded()` antes, `AILog` manual
 * depois, preço por minuto de áudio, não por token).
 */
import { type CopilotoAiCallOptions, combineAiCallSignal } from './aiCallSignal.js';

const OPENAI_AUDIO_TRANSCRIPTION_URL = 'https://api.openai.com/v1/audio/transcriptions';
/** Teto da chamada ao provedor: sem timeout, um Whisper pendurado segura um dos 2 slots do
 * worker para sempre e o retry/DLQ do BullMQ nunca dispara. Generoso porque áudio de reunião
 * longa leva minutos para transcrever — o teto é contra travamento, não contra lentidão. */
export const WHISPER_REQUEST_TIMEOUT_MS = 15 * 60_000;
const WHISPER_MODEL = 'whisper-1';
/** Preço público da OpenAI para whisper-1, USD por minuto de áudio (set/2026). */
export const WHISPER_USD_PER_MINUTE = 0.006;
/** Limite de arquivo da API de transcrição da OpenAI (25 MB): acima disso o provedor rejeita
 * com 413 — quem chama deve falhar de forma permanente e explícita, sem retry. */
export const WHISPER_MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export interface WhisperSegment {
  /** Segundos (float) — convertido para ms inteiros por quem persiste em `CopilotoTranscriptSegment`. */
  start: number;
  end: number;
  text: string;
}

export interface WhisperTranscriptionResult {
  text: string;
  durationSeconds: number;
  segments: WhisperSegment[];
}

export function isWhisperConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/webm;codecs=opus': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

function fileExtensionFor(mimeType: string): string {
  return EXTENSION_BY_MIME[mimeType] || 'webm';
}

/** Teto padrão da transcrição: áudio de reunião é longo, mas fetch travado não pode
 * segurar o slot do worker para sempre (antes não havia timeout nem signal). */
export const WHISPER_DEFAULT_TIMEOUT_MS = 180_000;

export async function transcribeAudioWithWhisper(
  audioBuffer: Buffer,
  mimeType: string,
  options?: CopilotoAiCallOptions,
): Promise<WhisperTranscriptionResult> {
  const signal = combineAiCallSignal(options, WHISPER_DEFAULT_TIMEOUT_MS);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('Transcrição indisponível: OPENAI_API_KEY não configurada.');
  }

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(audioBuffer)], { type: mimeType }),
    `audio.${fileExtensionFor(mimeType)}`,
  );
  form.append('model', WHISPER_MODEL);
  form.append('response_format', 'verbose_json');

  const res = await fetch(OPENAI_AUDIO_TRANSCRIPTION_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(WHISPER_REQUEST_TIMEOUT_MS),
    signal,
  });

  if (!res.ok) {
    const errorBody = await res.text().catch(() => '');
    throw new Error(`Whisper retornou ${res.status}: ${errorBody.slice(0, 300)}`);
  }

  const body = (await res.json()) as {
    text?: string;
    duration?: number;
    segments?: { start: number; end: number; text: string }[];
  };

  // Normaliza a resposta do provedor: timestamp/duração não-finito ou `end < start` quebraria
  // a persistência (`addTranscriptSegments` rejeita endMs < startMs com 400 e o job inteiro
  // falharia/repetiria pelo mesmo motivo) e custo NaN contaminaria o AILog/orçamento.
  const finiteOrZero = (value: number | undefined): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  return {
    text: body.text ?? '',
    durationSeconds: finiteOrZero(body.duration),
    segments: (body.segments ?? [])
      .filter((segment) => typeof segment.text === 'string' && segment.text.trim().length > 0)
      .map((segment) => {
        const start = finiteOrZero(segment.start);
        return {
          start,
          end: Math.max(start, finiteOrZero(segment.end)),
          text: segment.text.trim(),
        };
      }),
  };
}
