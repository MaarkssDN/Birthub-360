import { BaseProvider, type ProviderContext, type ProviderOptions, type ProviderResponse } from './BaseProvider.js';
import { ElevenLabsClient } from 'elevenlabs';
import { logger } from '../../logger.js';
import { withTimeout } from '../../http.js';

const ELEVENLABS_TIMEOUT_MS = 30_000;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export class ElevenLabsProvider extends BaseProvider {
  public id = 'ElevenLabs';
  public name = 'ElevenLabs TTS';
  public type = 'TTS' as const;
  private client?: ElevenLabsClient;

  public async initialize(_config: Record<string, unknown>): Promise<void> {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (apiKey) {
      this.client = new ElevenLabsClient({ apiKey });
    }
    logger.debug(`[${this.name}] Initialized`);
  }

  public async process(input: string, _context?: ProviderContext, options?: ProviderOptions): Promise<ProviderResponse> {
    const start = Date.now();

    if (!this.client) {
      // Must throw, not fabricate 1024 bytes of fake "speech" — a silent success here would
      // mean FailoverEngine never falls back to Voicebox, and the caller would play back
      // synthetic silence to a real caller believing TTS succeeded. See GeminiProvider.process
      // for the same rule applied to the LLM side of the chain.
      throw new Error('ElevenLabs API key não configurada.');
    }

    try {
      const responseStream = await withTimeout(
        this.client.textToSpeech.convertAsStream('cgSgspJ2msm6clMCkdW9', {
          output_format: 'mp3_44100_128',
          text: input,
          model_id: 'eleven_multilingual_v2',
          // Faixa suportada pela ElevenLabs é 0.7–1.2; config permite 0.25–4.
          ...(options?.speed !== undefined
            ? { voice_settings: { speed: Math.max(0.7, Math.min(1.2, options.speed)) } }
            : {}),
        },
        }),
        ELEVENLABS_TIMEOUT_MS,
      );

      // Áudio real do stream (antes: 1024 bytes fabricados). Teto de tamanho e de
      // tempo: stream infinito/pendurado vira falha e libera o failover.
      const chunks: Uint8Array[] = [];
      let total = 0;
      const collect = (async () => {
        for await (const chunk of responseStream as AsyncIterable<Uint8Array>) {
          total += chunk.byteLength;
          if (total > MAX_AUDIO_BYTES) {
            throw new Error('ElevenLabs: áudio excedeu o teto de 10MB.');
          }
          chunks.push(chunk);
        }
      })();
      await withTimeout(collect, ELEVENLABS_TIMEOUT_MS);
      if (total === 0) {
        throw new Error('ElevenLabs: stream de áudio vazio.');
      }
      const data = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.byteLength;
      }

      return {
        audio: { data, timestamp: Date.now(), isSpeech: true },
        latencyMs: Date.now() - start,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ err }, `[${this.name}] Error processing TTS`);
      throw new Error(`ElevenLabs API Error: ${msg}`);
    }
  }

  public async checkHealth(): Promise<boolean> {
    return !!this.client;
  }

  public async destroy(): Promise<void> {
    logger.debug(`[${this.name}] Destroyed`);
  }
}

export const elevenLabsProvider = new ElevenLabsProvider();
