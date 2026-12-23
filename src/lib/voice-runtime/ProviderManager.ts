import type { BaseProvider } from './providers/BaseProvider.js';
import { observability } from './Observability.js';
import { logger } from '../logger.js';
import { geminiProvider } from './providers/GeminiProvider.js';
import { openaiProvider } from './providers/OpenAIProvider.js';
import { anthropicProvider } from './providers/AnthropicProvider.js';
import { elevenLabsProvider } from './providers/ElevenLabsProvider.js';
import { voiceboxProvider } from './providers/VoiceboxProvider.js';
import { twilioProvider } from './providers/TwilioProvider.js';
import { withTimeout } from '../http.js';

async function isHealthy(provider: BaseProvider): Promise<boolean> {
  try {
    // Health pendurado não pode travar a seleção: teto de 5s, timeout/erro = unhealthy.
    return await withTimeout(provider.checkHealth(), 5_000);
  } catch {
    return false;
  }
}

export class ProviderManager {
  private providers: Map<string, BaseProvider> = new Map();

  public registerProvider(provider: BaseProvider) {
    this.providers.set(provider.id, provider);
    logger.debug(`[ProviderManager] Registered provider: ${provider.name} (${provider.type})`);
  }

  public getProvider(id: string): BaseProvider | undefined {
    return this.providers.get(id);
  }

  public getProvidersByType(type: 'STT' | 'LLM' | 'TTS' | 'E2E'): BaseProvider[] {
    return Array.from(this.providers.values()).filter((p) => p.type === type);
  }

  // Verdade de estado do canal: um provider saudável do tipo errado não é um
  // provider saudável para esta operação — entregar TTS para uma chamada LLM
  // (ou vice-versa) faz o FailoverEngine registrar sucesso de um canal que
  // nunca executou a operação pedida. Única exceção: GoogleGemini é tipado
  // E2E (Live) mas seu process() é LLM de texto e ele é o fallback LLM
  // garantido da cadeia (AGENTS.md bloqueador #6); E2E genérico (ex.: Twilio)
  // não vira LLM/TTS/STT por estar saudável.
  private isCompatible(provider: BaseProvider, type: 'STT' | 'LLM' | 'TTS' | 'E2E'): boolean {
    return provider.type === type || (provider.id === 'GoogleGemini' && type === 'LLM');
  }

  public async getHealthyProvider(
    preferredId: string,
    type: 'STT' | 'LLM' | 'TTS' | 'E2E',
    fallbacks: string[] = [],
  ): Promise<BaseProvider> {
    const preferred = this.getProvider(preferredId);

    if (preferred && this.isCompatible(preferred, type) && (await preferred.checkHealth())) {
    if (preferred && (await isHealthy(preferred))) {
      return preferred;
    }

    observability.logEvent('SYSTEM', 'PROVIDER_FAILOVER', {
      failed: preferredId,
      trying: fallbacks,
    });

    for (const fallbackId of fallbacks) {
      const fallbackProvider = this.getProvider(fallbackId);
      if (
        fallbackProvider &&
        this.isCompatible(fallbackProvider, type) &&
        (await fallbackProvider.checkHealth())
      ) {
      if (fallbackProvider && (await isHealthy(fallbackProvider))) {
        return fallbackProvider;
      }
    }

    throw new Error(`No healthy provider available for type ${type}`);
  }
}

export const providerManager = new ProviderManager();

// Register every runtime provider eagerly. Without this, `providers` stays empty forever —
// nothing in the codebase ever called `registerProvider` before (verified: no call site outside
// this file as of the Onda 2 failover audit), so `getHealthyProvider` unconditionally threw
// "No healthy provider available" for every single attempt, meaning FailoverEngine could never
// actually reach any provider, let alone the guaranteed GoogleGemini fallback. Registration
// happens once, at module load, so any caller that imports `providerManager` (directly or via
// FailoverEngine/SessionManager) gets a populated registry regardless of import order.
providerManager.registerProvider(geminiProvider);
providerManager.registerProvider(openaiProvider);
providerManager.registerProvider(anthropicProvider);
providerManager.registerProvider(elevenLabsProvider);
providerManager.registerProvider(voiceboxProvider);
providerManager.registerProvider(twilioProvider);
