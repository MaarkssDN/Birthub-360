import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ObservabilityEngine } from '../../../../src/lib/voice-runtime/Observability.js';

const { debug } = vi.hoisted(() => ({ debug: vi.fn() }));
vi.mock('../../../../src/lib/logger.js', () => ({ logger: { debug } }));

describe('voice runtime observability', () => {
  beforeEach(() => debug.mockClear());

  it('correlates managed sessions without exporting the event payload', () => {
    const engine = new ObservabilityEngine();
    const sessionId = 'sess_00000000-0000-4000-8000-000000000001';
    const payload = { detail: 'synthetic voice fixture', count: 1 };
    const event = engine.logEvent(sessionId, 'SESSION_CREATED', payload);

    expect(engine.getEvents(sessionId)).toEqual([event]);
    expect(event.payload).toBe(payload);
    expect(debug).toHaveBeenCalledExactlyOnceWith(
      { eventId: event.id, voiceSessionId: sessionId, eventType: 'SESSION_CREATED' },
      'Voice runtime event',
    );
  });

  it('represents system and noncanonical identifiers safely without changing runtime events', () => {
    const engine = new ObservabilityEngine();
    const systemEvent = engine.logEvent('SYSTEM', 'IntentEngine.analyzeIntent');
    const externalEvent = engine.logEvent('partner-session', 'Unclassified external event');

    expect(engine.getEvents('partner-session')).toEqual([externalEvent]);
    expect(debug).toHaveBeenNthCalledWith(
      1,
      { eventId: systemEvent.id, voiceSessionId: 'SYSTEM', eventType: 'IntentEngine.analyzeIntent' },
      'Voice runtime event',
    );
    expect(debug).toHaveBeenNthCalledWith(
      2,
      { eventId: externalEvent.id, voiceSessionId: undefined, eventType: 'UNCLASSIFIED' },
      'Voice runtime event',
    );
  });
});
