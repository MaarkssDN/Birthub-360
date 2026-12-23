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
    expect(event.payload).toEqual(payload);
    expect(event.payload).not.toBe(payload);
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

  it('bounds retained sessions/events and expires events by TTL', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T17:31:00.000Z'));
      const engine = new ObservabilityEngine({
        eventTtlMs: 1_000,
        maxEventsPerSession: 2,
        maxSessions: 2,
        maxActiveSpans: 2,
        spanTtlMs: 1_000,
      });

      engine.logEvent('old-session', 'OLD');
      engine.logEvent('busy-session', 'ONE');
      engine.logEvent('busy-session', 'TWO');
      engine.logEvent('busy-session', 'THREE');
      engine.logEvent('new-session', 'NEW');

      expect(engine.getEvents('old-session')).toEqual([]);
      expect(engine.getEvents('busy-session').map((event) => event.type)).toEqual([
        'TWO',
        'THREE',
      ]);

      vi.advanceTimersByTime(1_001);
      expect(engine.getEvents('busy-session')).toEqual([]);
      expect(engine.getEvents('new-session')).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds active spans, expires abandoned spans and still records completion', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-18T17:31:00.000Z'));
      const engine = new ObservabilityEngine({
        eventTtlMs: 10_000,
        maxEventsPerSession: 10,
        maxSessions: 10,
        maxActiveSpans: 2,
        spanTtlMs: 1_000,
      });

      engine.startSpan('span-1');
      engine.startSpan('span-2');
      engine.startSpan('span-3');
      expect(engine.endSpan('span-1', 'session-1', 'EVICTED')).toBeUndefined();
      expect(engine.getEvents('session-1').map((event) => event.type)).toEqual(['EVICTED']);

      vi.advanceTimersByTime(1_001);
      expect(engine.endSpan('span-3', 'session-1', 'EXPIRED')).toBeUndefined();
      expect(engine.getEvents('session-1').map((event) => event.type)).toEqual([
        'EVICTED',
        'EXPIRED',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
