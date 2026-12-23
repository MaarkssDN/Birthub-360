import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/lib/voice-hub/services/settingService.js', () => ({
  getAiConsent: vi.fn(async () => ({ granted: true })),
}));

vi.mock('../../../../src/lib/voice-runtime/FailoverEngine.js', () => ({
  failoverEngine: {
    executeWithFailover: vi.fn(async (_sessionId: string, operation: string) => ({
      result: operation === 'GenerateResponse' ? { text: 'resposta' } : { audio: undefined },
      providerUsed: 'mock',
      usedFallback: false,
    })),
  },
}));

import { SessionManager } from '../../../../src/lib/voice-runtime/SessionManager.js';

// FIX-REGRESSOES-9 (Ester 108): session.history nunca era preenchido — intenção,
// follow-up pós-chamada e webhook call.completed sempre viam histórico vazio.
describe('SessionManager history', () => {
  it('records user and assistant turns in session.history', async () => {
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

    await manager.handleUserText(session.sessionId, 'quero agendar');

    expect(session.history.map((t) => [t.role, t.content])).toEqual([
      ['user', 'quero agendar'],
      ['assistant', 'resposta'],
    ]);
    expect(manager.getSessionIntents(session.sessionId)).toHaveLength(1);
  });
});
