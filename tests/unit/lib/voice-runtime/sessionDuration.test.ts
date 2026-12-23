import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/lib/voice-hub/services/webhook.service.js', () => ({
  webhookService: { dispatch: vi.fn(async () => undefined) },
}));

import { latencyMonitor } from '../../../../src/lib/voice-runtime/LatencyMonitor.js';
import { SessionManager } from '../../../../src/lib/voice-runtime/SessionManager.js';

// Ester 108 (despacho direto 15:57): durationMs/latencyMs nunca eram calculados —
// webhook call.completed e follow-up sempre recebiam 0.
describe('SessionManager duration/latency', () => {
  it('computes durationMs and latencyMs on endSession', () => {
    vi.useFakeTimers();
    try {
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
      latencyMonitor.recordMetric(session.sessionId, 'llmMs', 120);
      vi.advanceTimersByTime(5000);
      manager.endSession(session.sessionId);
      expect(session.durationMs).toBe(5000);
      expect(session.latencyMs).toBe(120);
    } finally {
      vi.useRealTimers();
    }
  });
});
