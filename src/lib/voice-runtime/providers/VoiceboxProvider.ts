import {
  BaseProvider,
  type ProviderResponse,
  type ProviderInput,
  type ProviderContext,
} from './BaseProvider.js';
import { logger } from '../../logger.js';
import { readResponseBodyWithLimit } from '../../http.js';

export class VoiceboxProvider extends BaseProvider {
  public id = 'Voicebox';
  public name = 'Voicebox Local TTS';
  public type = 'TTS' as const;
  private apiUrl: string;
  private isAvailable: boolean = false;

  constructor() {
    super();
    this.apiUrl = process.env.VOICEBOX_API_URL || 'http://127.0.0.1:17493';
  }

  public async initialize(_config: Record<string, unknown>): Promise<void> {
    try {
      this.isAvailable = true;
      logger.debug(`[${this.name}] Initialized pointing to ${this.apiUrl}`);
    } catch (err) {
      logger.warn({ err }, `[${this.name}] Failed to initialize`);
    }
  }

  public async process(input: ProviderInput, context?: ProviderContext): Promise<ProviderResponse> {
    const start = Date.now();
    // No caller currently threads a voice selection through `context`; keep
    // the previous default while allowing a future `{ voiceId }` context.
    const voiceId = typeof context?.voiceId === 'string' ? context.voiceId : 'default';

    try {
      const response = await fetch(`${this.apiUrl}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: input, voice: voiceId }),
      });

      if (!response.ok) {
        throw new Error(`Voicebox API error: ${response.statusText}`);
      }

      // Teto de 25 MB: resposta TTS não pode estourar a memória do processo.
      const buffer = new Uint8Array(await readResponseBodyWithLimit(response, 25 * 1024 * 1024));

      return {
        audio: {
          data: buffer,
          timestamp: Date.now(),
          isSpeech: true,
        },
        latencyMs: Date.now() - start,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ err }, `[${this.name}] Error processing TTS`);
      // Must throw, not return silent empty/non-speech audio — a swallowed failure here means
      // FailoverEngine never tries the next TTS provider. See ElevenLabsProvider.process for
      // the same rule.
      throw new Error(`Voicebox API Error: ${msg}`);
    }
  }

  public async checkHealth(): Promise<boolean> {
    if (!this.isAvailable) return false;
    try {
      const res = await fetch(`${this.apiUrl}/docs`, { method: 'GET' });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async destroy(): Promise<void> {
    logger.debug(`[${this.name}] Destroyed`);
  }
}

export const voiceboxProvider = new VoiceboxProvider();
