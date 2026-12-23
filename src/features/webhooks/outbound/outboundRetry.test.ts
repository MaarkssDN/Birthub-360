import { describe, expect, it } from 'vitest';
import { OutboundDeliveryClaimStore } from './deliveryClaim.js';
import { buildOutboundDeliveryIdempotencyKey, fingerprintOutboundPayload } from './idempotency.js';
import { classifyOutboundDeliveryOutcome, parseRetryAfterMs, planOutboundRetry } from './retry.js';
import { buildOutboundDeliveryHeaders, verifyOutboundWebhookSignature } from './signing.js';

const SECRET = 'segredo-de-teste-com-mais-de-16-chars';
const NOW = 1_767_000_000;

describe('classificação de resultado da entrega', () => {
  it('2xx entregue; 408/425/429/5xx retentável; demais 4xx/3xx permanente', () => {
    for (const status of [200, 201, 204]) {
      expect(classifyOutboundDeliveryOutcome({ status })).toBe('delivered');
    }
    for (const status of [408, 425, 429, 500, 502, 503]) {
      expect(classifyOutboundDeliveryOutcome({ status })).toBe('retryable');
    }
    for (const status of [301, 400, 401, 403, 404, 410, 422]) {
      expect(classifyOutboundDeliveryOutcome({ status })).toBe('permanent');
    }
    expect(classifyOutboundDeliveryOutcome({})).toBe('permanent');
    expect(classifyOutboundDeliveryOutcome({ status: Number.NaN })).toBe('permanent');
  });

  it('rede/timeout/dns retentável; TLS permanente', () => {
    expect(classifyOutboundDeliveryOutcome({ errorKind: 'network' })).toBe('retryable');
    expect(classifyOutboundDeliveryOutcome({ errorKind: 'timeout' })).toBe('retryable');
    expect(classifyOutboundDeliveryOutcome({ errorKind: 'dns' })).toBe('retryable');
    expect(classifyOutboundDeliveryOutcome({ errorKind: 'tls' })).toBe('permanent');
  });
});

describe('Retry-After e plano de retry', () => {
  it('parseia segundos e HTTP-date; inválido vira null', () => {
    expect(parseRetryAfterMs('30', NOW * 1_000)).toBe(30_000);
    expect(parseRetryAfterMs('0', NOW * 1_000)).toBe(0);
    const date = new Date((NOW + 45) * 1_000).toUTCString();
    expect(parseRetryAfterMs(date, NOW * 1_000)).toBe(45_000);
    expect(parseRetryAfterMs('lixo', NOW * 1_000)).toBeNull();
    expect(parseRetryAfterMs(null, NOW * 1_000)).toBeNull();
    expect(parseRetryAfterMs('-5', NOW * 1_000)).toBeNull();
  });

  it('permanente vai direto à DLQ sem consumir tentativas', () => {
    expect(planOutboundRetry({ attempt: 1, status: 404 })).toEqual({
      action: 'dead-letter',
      delayMs: 0,
      reason: 'permanent HTTP 404',
    });
    expect(planOutboundRetry({ attempt: 1, errorKind: 'tls' }).action).toBe('dead-letter');
    expect(planOutboundRetry({ attempt: 1, status: 200 }).action).toBe('delivered');
  });

  it('retentável usa backoff; Retry-After é piso; teto duro limita abuso', () => {
    const backoff = { randomFn: () => 0 };
    expect(planOutboundRetry({ attempt: 1, status: 503, backoff })).toMatchObject({
      action: 'retry',
      delayMs: 500,
    });
    expect(
      planOutboundRetry({ attempt: 1, status: 429, retryAfterHeader: '30', backoff }),
    ).toMatchObject({ action: 'retry', delayMs: 30_000, reason: 'retry-after honored' });
    expect(
      planOutboundRetry({ attempt: 1, status: 429, retryAfterHeader: '999999', backoff }).delayMs,
    ).toBe(3_600_000);
  });

  it('tentativas esgotadas vão à DLQ', () => {
    expect(planOutboundRetry({ attempt: 5, maxAttempts: 5, status: 503 }).action).toBe(
      'dead-letter',
    );
    expect(planOutboundRetry({ attempt: 4, maxAttempts: 5, status: 503 }).action).toBe('retry');
  });
});

describe('claim de idempotência', () => {
  const keyA = buildOutboundDeliveryIdempotencyKey({
    organizationId: 'org-a',
    endpointId: 'ep-1',
    eventId: 'evt_1',
  });
  const keyB = buildOutboundDeliveryIdempotencyKey({
    organizationId: 'org-b',
    endpointId: 'ep-1',
    eventId: 'evt_1',
  });
  const fp = fingerprintOutboundPayload({ id: 'evt_1', valor: 10 });
  const fpOther = fingerprintOutboundPayload({ id: 'evt_1', valor: 11 });
  const t0 = NOW * 1_000;

  it('primeiro reivindica; simultâneo espera; concluído vira duplicata; outro tenant não colide', () => {
    const store = new OutboundDeliveryClaimStore(60_000);
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 })).toBe('claimed');
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 + 1 })).toBe('in-progress');
    expect(store.claim({ key: keyB, fingerprint: fp, nowMs: t0 + 1 })).toBe('claimed');
    expect(store.complete(keyA, t0 + 2)).toBe(true);
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 + 3 })).toBe('duplicate');
  });

  it('mesma chave com payload diverso é conflito em qualquer estado', () => {
    const store = new OutboundDeliveryClaimStore(60_000);
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 })).toBe('claimed');
    expect(store.claim({ key: keyA, fingerprint: fpOther, nowMs: t0 + 1 })).toBe('conflict');
    store.complete(keyA, t0 + 2);
    expect(store.claim({ key: keyA, fingerprint: fpOther, nowMs: t0 + 3 })).toBe('conflict');
  });

  it('release libera só claim em andamento; concluído nunca é liberado', () => {
    const store = new OutboundDeliveryClaimStore(60_000);
    store.claim({ key: keyA, fingerprint: fp, nowMs: t0 });
    expect(store.release(keyA)).toBe(true);
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 + 1 })).toBe('claimed');
    store.complete(keyA, t0 + 2);
    expect(store.release(keyA)).toBe(false);
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 + 3 })).toBe('duplicate');
  });

  it('TTL expirado permite reivindicar de novo; prune limpa', () => {
    const store = new OutboundDeliveryClaimStore(1_000);
    store.claim({ key: keyA, fingerprint: fp, nowMs: t0 });
    store.complete(keyA, t0);
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 + 999 })).toBe('duplicate');
    expect(store.claim({ key: keyA, fingerprint: fp, nowMs: t0 + 1_001 })).toBe('claimed');
    expect(store.prune(t0 + 5_000)).toBe(1);
  });

  it('chave sem escopo de tenant ou fingerprint malformado são recusados', () => {
    const store = new OutboundDeliveryClaimStore();
    expect(() => store.claim({ key: 'evt_1', fingerprint: fp, nowMs: t0 })).toThrow();
    expect(() => store.claim({ key: keyA, fingerprint: 'x', nowMs: t0 })).toThrow();
  });
});

describe('headers completos da entrega', () => {
  it('assinatura verificável + evento + chave de idempotência tenant-scoped', () => {
    const body = JSON.stringify({ id: 'evt_1', organizationId: 'org-a' });
    const key = buildOutboundDeliveryIdempotencyKey({
      organizationId: 'org-a',
      endpointId: 'ep-1',
      eventId: 'evt_1',
    });
    const headers = buildOutboundDeliveryHeaders({
      body,
      secret: SECRET,
      timestampSeconds: NOW,
      eventId: 'evt_1',
      idempotencyKey: key,
    });
    expect(headers['x-birthub-event-id']).toBe('evt_1');
    expect(headers['x-birthub-idempotency-key']).toBe(key);
    expect(headers['x-birthub-timestamp']).toBe(String(NOW));
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: headers['x-birthub-signature'],
        secrets: [SECRET],
        nowSeconds: NOW,
      }),
    ).toBe(true);
  });

  it('evento vazio, chave malformada ou segredo fraco abortam antes do envio', () => {
    const base = { body: '{}', secret: SECRET, timestampSeconds: NOW, eventId: 'evt_1' };
    const key = buildOutboundDeliveryIdempotencyKey({
      organizationId: 'org-a',
      endpointId: 'ep-1',
      eventId: 'evt_1',
    });
    expect(() =>
      buildOutboundDeliveryHeaders({ ...base, eventId: ' ', idempotencyKey: key }),
    ).toThrow();
    expect(() => buildOutboundDeliveryHeaders({ ...base, idempotencyKey: 'evt_1' })).toThrow();
    expect(() =>
      buildOutboundDeliveryHeaders({ ...base, secret: 'curto', idempotencyKey: key }),
    ).toThrow();
  });
});
