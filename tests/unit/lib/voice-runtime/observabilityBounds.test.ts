import { describe, expect, it, vi } from 'vitest';
import { ObservabilityEngine } from '../../../../src/lib/voice-runtime/Observability.js';

// FIX-REGRESSOES-ORDEM-20261215 (Ester 108, frente 2): o store em memória de
// observabilidade crescia sem limite (eventos, sessões e spans) pela vida do processo.
describe('ObservabilityEngine bounds', () => {
  it('caps events per session keeping the most recent', () => {
    const engine = new ObservabilityEngine({ maxEventsPerSession: 3 });
    for (let i = 0; i < 5; i += 1) engine.logEvent('s1', 'EVT', { i });
    const events = engine.getEvents('s1');
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.payload.i)).toEqual([2, 3, 4]);
  });

  it('evicts least-recently-used sessions beyond the cap', () => {
    const engine = new ObservabilityEngine({ maxTrackedSessions: 2 });
    engine.logEvent('s1', 'EVT');
    engine.logEvent('s2', 'EVT');
    engine.logEvent('s1', 'EVT'); // refresh s1
    engine.logEvent('s3', 'EVT'); // evicts s2
    expect(engine.getEvents('s1')).toHaveLength(2);
    expect(engine.getEvents('s2')).toEqual([]);
    expect(engine.getEvents('s3')).toHaveLength(1);
  });

  it('expires spans whose endSpan never arrives and caps active spans', () => {
    vi.useFakeTimers();
    try {
      const engine = new ObservabilityEngine({ spanTtlMs: 1000, maxActiveSpans: 2 });
      engine.startSpan('abandoned');
      vi.advanceTimersByTime(1001);
      engine.startSpan('fresh');
      expect(engine.endSpan('abandoned', 's1', 'DONE')).toBeUndefined();
      expect(engine.endSpan('fresh', 's1', 'DONE')).toBe(0);

      engine.startSpan('a');
      engine.startSpan('b');
      engine.startSpan('c'); // evicts oldest (a)
      expect(engine.endSpan('a', 's1', 'DONE')).toBeUndefined();
      expect(engine.endSpan('c', 's1', 'DONE')).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
