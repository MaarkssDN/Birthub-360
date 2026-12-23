import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/lib/voice-hub/services/settingService.js', () => ({
  getAiConsent: vi.fn(async () => ({ granted: true })),
}));

vi.mock('../../../../src/lib/voice-runtime/FailoverEngine.js', () => ({
  failoverEngine: {
    executeWithFailover: vi.fn(async () => {
      throw new Error('provider down');
    }),
  },
}));

import { observability } from '../../../../src/lib/voice-runtime/Observability.js';
import { SessionManager } from '../../../../src/lib/voice-runtime/SessionManager.js';

// FIX-REGRESSOES-ORDEM-20261215 (Ester 108, frente 6): prova dedicada da frente 5 —
// erro de LLM fecha o span como LLM_FAILED em vez de vazar até o TTL.
describe('SessionManager span failure', () => {
  it('closes the LLM span as LLM_FAILED when the provider throws', async () => {
    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_test',
      'caller_1',
      {
        providerStt: 'whisper',
        providerLlm: 'OpenAI',
        providerTts: 'Voicebox',
        model: 'gpt-4o',
        fallbacks: [],
        timeoutMs: 15000,
        retryCount: 0,
        temperature: 0.2,
        silenceThresholdMs: 800,
        speed: 1.0,
        bargeInEnabled: true,
        streamingEnabled: true,
      },
      'tenant_test',
    );

    await manager.handleUserText(session.sessionId, 'olá');

    const events = observability.getEvents(session.sessionId);
    const failed = events.find((e) => e.type === 'LLM_FAILED');
    expect(failed?.payload.error).toBe('provider down');
    expect(typeof failed?.payload.latency).toBe('number');
    expect(events.some((e) => e.type === 'SESSION_ERROR')).toBe(true);
    expect(events.some((e) => e.type === 'LLM_COMPLETED')).toBe(false);
  });
});
