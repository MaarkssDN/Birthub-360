import { logger } from '../logger.js';
import type { RuntimeEvent } from './types.js';

const RUNTIME_SESSION_ID = /^sess_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// In-memory diagnostic retention only. The bounds keep a long-lived voice
// process from retaining every session/event/span forever; durable audit and
// metrics belong in their dedicated stores, not in this runtime buffer.
export const OBSERVABILITY_EVENT_TTL_MS = 60 * 60 * 1000;
export const OBSERVABILITY_MAX_EVENTS_PER_SESSION = 200;
export const OBSERVABILITY_MAX_SESSIONS = 1_000;
export const OBSERVABILITY_MAX_ACTIVE_SPANS = 1_000;
export const OBSERVABILITY_SPAN_TTL_MS = 30 * 60 * 1000;

export interface ObservabilityEngineOptions {
  eventTtlMs?: number;
  maxEventsPerSession?: number;
  maxSessions?: number;
  maxActiveSpans?: number;
  spanTtlMs?: number;
}

function positiveBound(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function logSessionId(sessionId: string): string | undefined {
  if (sessionId === 'SYSTEM' || RUNTIME_SESSION_ID.exec(sessionId)?.[0] === sessionId) {
    return sessionId;
  }
  return undefined;
}

function logEventType(type: string): string {
  return type.length > 0 && type.length <= 80 && !/[^A-Za-z0-9_.-]/.test(type)
    ? type
    : 'UNCLASSIFIED';
}

// Bounds for the in-memory store (FIX-REGRESSOES-ORDEM-20261215, Ester 108, frente 2):
// events/sessions/spans previously grew without limit for the life of the process — a
// long-lived voice runtime leaked memory per session and retained payloads indefinitely.
export const MAX_EVENTS_PER_SESSION = 500;
export const MAX_TRACKED_SESSIONS = 1000;
export const MAX_ACTIVE_SPANS = 1000;
export const SPAN_TTL_MS = 15 * 60 * 1000;

export interface ObservabilityLimits {
  maxEventsPerSession?: number;
  maxTrackedSessions?: number;
  maxActiveSpans?: number;
  spanTtlMs?: number;
}

export class ObservabilityEngine {
  private events: Map<string, RuntimeEvent[]> = new Map();
  private activeSpans: Map<string, number> = new Map();
  private readonly limits: Required<ObservabilityLimits>;

  constructor(limits: ObservabilityLimits = {}) {
    this.limits = {
      maxEventsPerSession: limits.maxEventsPerSession ?? MAX_EVENTS_PER_SESSION,
      maxTrackedSessions: limits.maxTrackedSessions ?? MAX_TRACKED_SESSIONS,
      maxActiveSpans: limits.maxActiveSpans ?? MAX_ACTIVE_SPANS,
      spanTtlMs: limits.spanTtlMs ?? SPAN_TTL_MS,
    };
  private readonly eventTtlMs: number;
  private readonly maxEventsPerSession: number;
  private readonly maxSessions: number;
  private readonly maxActiveSpans: number;
  private readonly spanTtlMs: number;
  private lastEventPruneAt = 0;
  private lastSpanPruneAt = 0;
  constructor(options: ObservabilityEngineOptions = {}) {
    this.eventTtlMs = positiveBound(options.eventTtlMs, OBSERVABILITY_EVENT_TTL_MS);
    this.maxEventsPerSession = positiveBound(
      options.maxEventsPerSession,
      OBSERVABILITY_MAX_EVENTS_PER_SESSION,
    );
    this.maxSessions = positiveBound(options.maxSessions, OBSERVABILITY_MAX_SESSIONS);
    this.maxActiveSpans = positiveBound(options.maxActiveSpans, OBSERVABILITY_MAX_ACTIVE_SPANS);
    this.spanTtlMs = positiveBound(options.spanTtlMs, OBSERVABILITY_SPAN_TTL_MS);
  }
  private pruneExpiredEvents(now: number) {
    // Lazy, throttled expiry: retention is bounded by the caps below even
    // between sweeps, and a hot voice path does not scan every session.
    if (now - this.lastEventPruneAt < Math.min(60_000, this.eventTtlMs)) return;
    this.lastEventPruneAt = now;
    const cutoff = now - this.eventTtlMs;
    for (const [sessionId, events] of this.events) {
      const retained = events.filter((event) => event.timestamp > cutoff);
      if (retained.length === 0) {
        this.events.delete(sessionId);
      } else if (retained.length !== events.length) {
        this.events.set(sessionId, retained);
      }
    }
  }
  private pruneExpiredSpans(now: number) {
    if (now - this.lastSpanPruneAt < Math.min(60_000, this.spanTtlMs)) return;
    this.lastSpanPruneAt = now;
    const cutoff = now - this.spanTtlMs;
    for (const [spanId, startedAt] of this.activeSpans) {
      if (startedAt <= cutoff) {
        this.activeSpans.delete(spanId);
      }
    }
  }

  public logEvent(
    sessionId: string,
    type: string,
    payload: Record<string, unknown> = {},
  ): RuntimeEvent {
    const now = Date.now();
    this.pruneExpiredEvents(now);

    const event: RuntimeEvent = {
      id: crypto.randomUUID(),
      timestamp: now,
      type,
      // Do not retain the caller's object identity. Producers remain
      // responsible for minimizing nested payload values before logging.
      payload: { ...payload },
    };

    const existing = this.events.get(sessionId);
    if (existing) {
      // Refresh LRU position: actively-used sessions survive eviction.
      this.events.delete(sessionId);
      this.events.set(sessionId, existing);
      existing.push(event);
      if (existing.length > this.limits.maxEventsPerSession) {
        existing.splice(0, existing.length - this.limits.maxEventsPerSession);
      }
    } else {
      this.events.set(sessionId, [event]);
      while (this.events.size > this.limits.maxTrackedSessions) {
        const oldest = this.events.keys().next().value;
        if (oldest === undefined) break;
        this.events.delete(oldest);
      }
    const existing = this.events.get(sessionId) ?? [];
    // Refresh insertion order so eviction below is least-recently-active.
    this.events.delete(sessionId);
    existing.push(event);
    if (existing.length > this.maxEventsPerSession) {
      existing.splice(0, existing.length - this.maxEventsPerSession);
    }
    this.events.set(sessionId, existing);

    while (this.events.size > this.maxSessions) {
      const oldestSessionId = this.events.keys().next().value;
      if (oldestSessionId === undefined) break;
      this.events.delete(oldestSessionId);
    }

    // Keep sensitive event payloads in the runtime, not in persisted debug logs.
    logger.debug(
      {
        eventId: event.id,
        voiceSessionId: logSessionId(sessionId),
        eventType: logEventType(type),
      },
      'Voice runtime event',
    );
    return event;
  }

  public startSpan(spanId: string) {
    const now = Date.now();
    // Spans whose endSpan never arrives (crash path, abandoned session) expire instead
    // of accumulating; the cap is a hard backstop.
    for (const [id, startedAt] of this.activeSpans) {
      if (now - startedAt > this.limits.spanTtlMs) this.activeSpans.delete(id);
    }
    this.activeSpans.delete(spanId);
    this.activeSpans.set(spanId, now);
    while (this.activeSpans.size > this.limits.maxActiveSpans) {
      const oldest = this.activeSpans.keys().next().value;
      if (oldest === undefined) break;
      this.activeSpans.delete(oldest);
    this.pruneExpiredSpans(now);

    while (this.activeSpans.size > this.maxActiveSpans) {
      const oldestSpanId = this.activeSpans.keys().next().value;
      if (oldestSpanId === undefined) break;
      this.activeSpans.delete(oldestSpanId);
    }
  }

  public endSpan(
    spanId: string,
    sessionId: string,
    type: string,
    additionalPayload: Record<string, unknown> = {},
  ) {
    const now = Date.now();
    this.pruneExpiredSpans(now);
    const start = this.activeSpans.get(spanId);
    this.activeSpans.delete(spanId);

    const latency = start === undefined ? undefined : now - start;
    this.logEvent(sessionId, type, {
      ...additionalPayload,
      ...(latency === undefined ? {} : { latency }),
    });

    return latency;
  }

  public getEvents(sessionId: string): RuntimeEvent[] {
    this.pruneExpiredEvents(Date.now());
    return [...(this.events.get(sessionId) ?? [])];
  }
}

export const observability = new ObservabilityEngine();
