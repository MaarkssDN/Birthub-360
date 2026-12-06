import { logger } from '../logger.js';
import type { RuntimeEvent } from './types.js';

const RUNTIME_SESSION_ID = /^sess_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

export class ObservabilityEngine {
  private events: Map<string, RuntimeEvent[]> = new Map();
  private activeSpans: Map<string, number> = new Map();

  public logEvent(
    sessionId: string,
    type: string,
    payload: Record<string, unknown> = {},
  ): RuntimeEvent {
    const event: RuntimeEvent = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      type,
      payload,
    };

    if (!this.events.has(sessionId)) {
      this.events.set(sessionId, []);
    }

    this.events.get(sessionId)?.push(event);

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
    this.activeSpans.set(spanId, Date.now());
  }

  public endSpan(
    spanId: string,
    sessionId: string,
    type: string,
    additionalPayload: Record<string, unknown> = {},
  ) {
    const start = this.activeSpans.get(spanId);
    if (!start) return;

    const latency = Date.now() - start;
    this.logEvent(sessionId, type, { ...additionalPayload, latency });
    this.activeSpans.delete(spanId);

    return latency;
  }

  public getEvents(sessionId: string): RuntimeEvent[] {
    return this.events.get(sessionId) || [];
  }
}

export const observability = new ObservabilityEngine();
