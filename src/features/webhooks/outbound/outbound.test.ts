import { describe, expect, it } from 'vitest';
import { computeOutboundWebhookBackoffWithJitter } from './dispatcher.js';
import { signOutboundWebhookBody, verifyOutboundWebhookSignature } from './signing.js';
import {
  buildOutboundDeliveryIdempotencyKey,
  classifyOutboundDelivery,
  fingerprintOutboundPayload,
} from './idempotency.js';
import { signOutboundWebhookBody, verifyOutboundWebhookSignature } from './signing.js';
import { assertExportRowsBelongToTenant, tenantExportWhere } from './tenantExport.js';

const SECRET = 'segredo-de-teste-com-mais-de-16-chars';
const OTHER_SECRET = 'outro-segredo-tambem-longo-o-bastante';
const NOW = 1_767_000_000;

describe('computeOutboundWebhookBackoffWithJitter', () => {
  it('respeita piso/teto do jitter por tentativa', () => {
    expect(computeOutboundWebhookBackoffWithJitter(1, { randomFn: () => 0 })).toBe(500);
    expect(computeOutboundWebhookBackoffWithJitter(1, { randomFn: () => 1 })).toBe(1_000);
    expect(computeOutboundWebhookBackoffWithJitter(3, { randomFn: () => 0 })).toBe(2_000);
    expect(computeOutboundWebhookBackoffWithJitter(30, { randomFn: () => 1 })).toBe(60_000);
  });

  it('entradas inválidas nunca produzem NaN nem estouram o teto', () => {
    for (const attempt of [Number.NaN, Number.POSITIVE_INFINITY, -5, 0, 2.9]) {
      const delay = computeOutboundWebhookBackoffWithJitter(attempt, { randomFn: () => 0.5 });
      expect(Number.isFinite(delay)).toBe(true);
      expect(delay).toBeGreaterThanOrEqual(500);
      expect(delay).toBeLessThanOrEqual(60_000);
    }
    expect(
      computeOutboundWebhookBackoffWithJitter(1, {
        baseDelayMs: Number.NaN,
        maxDelayMs: Number.POSITIVE_INFINITY,
        randomFn: () => Number.NaN,
      }),
    ).toBe(750);
    expect(computeOutboundWebhookBackoffWithJitter(1, { randomFn: () => 42 })).toBe(1_000);
    expect(computeOutboundWebhookBackoffWithJitter(1, { randomFn: () => -1 })).toBe(500);
  });
});

describe('assinatura HMAC de saída', () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'lead.created', organizationId: 'org-a' });

  it('assina e verifica o corpo exato dentro da janela', () => {
    const signed = signOutboundWebhookBody({ body, secret: SECRET, timestampSeconds: NOW });
    expect(signed.signatureHeader).toMatch(new RegExp(`^t=${NOW},v1=[0-9a-f]{64}$`));
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: signed.signatureHeader,
        secrets: [SECRET],
        nowSeconds: NOW + 60,
      }),
    ).toBe(true);
  });

  it('corpo adulterado, segredo errado e replay fora da janela falham', () => {
    const signed = signOutboundWebhookBody({ body, secret: SECRET, timestampSeconds: NOW });
    const base = { signatureHeader: signed.signatureHeader, nowSeconds: NOW };
    expect(verifyOutboundWebhookSignature({ ...base, body: `${body} `, secrets: [SECRET] })).toBe(
      false,
    );
    expect(verifyOutboundWebhookSignature({ ...base, body, secrets: [OTHER_SECRET] })).toBe(false);
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: signed.signatureHeader,
        secrets: [SECRET],
        nowSeconds: NOW + 301,
      }),
    ).toBe(false);
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: signed.signatureHeader,
        secrets: [SECRET],
        nowSeconds: NOW - 301,
      }),
    ).toBe(false);
  });

  it('rotação: segredo anterior ainda verifica; depois de removido, não', () => {
    const signed = signOutboundWebhookBody({ body, secret: OTHER_SECRET, timestampSeconds: NOW });
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: signed.signatureHeader,
        secrets: [SECRET, OTHER_SECRET],
        nowSeconds: NOW,
      }),
    ).toBe(true);
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: signed.signatureHeader,
        secrets: [SECRET],
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });

  it('fail-closed: segredo ausente/curto não assina; header malformado não verifica', () => {
    expect(() => signOutboundWebhookBody({ body, secret: '', timestampSeconds: NOW })).toThrow();
    expect(() =>
      signOutboundWebhookBody({ body, secret: 'curto', timestampSeconds: NOW }),
    ).toThrow();
    expect(() => signOutboundWebhookBody({ body, secret: SECRET, timestampSeconds: 0 })).toThrow();
    for (const header of [
      '',
      'lixo',
      `t=${NOW}`,
      `v1=${'a'.repeat(64)}`,
      `t=abc,v1=${'a'.repeat(64)}`,
    ]) {
      expect(
        verifyOutboundWebhookSignature({
          body,
          signatureHeader: header,
          secrets: [SECRET],
          nowSeconds: NOW,
        }),
      ).toBe(false);
    }
    const signed = signOutboundWebhookBody({ body, secret: SECRET, timestampSeconds: NOW });
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: signed.signatureHeader,
        secrets: ['curto'],
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });
});

describe('idempotência de entrega', () => {
  it('chave determinística por tenant+endpoint+evento, sem colisão de fronteira', () => {
    const key = buildOutboundDeliveryIdempotencyKey({
      organizationId: 'org-a',
      endpointId: 'ep-1',
      eventId: 'evt_1',
    });
    expect(key).toMatch(/^whk_[0-9a-f]{64}$/);
    expect(
      buildOutboundDeliveryIdempotencyKey({
        organizationId: 'org-a',
        endpointId: 'ep-1',
        eventId: 'evt_1',
      }),
    ).toBe(key);
    // Mesmo evento, outro tenant ou outro endpoint: entrega distinta.
    expect(
      buildOutboundDeliveryIdempotencyKey({
        organizationId: 'org-b',
        endpointId: 'ep-1',
        eventId: 'evt_1',
      }),
    ).not.toBe(key);
    expect(
      buildOutboundDeliveryIdempotencyKey({
        organizationId: 'org-a',
        endpointId: 'ep-2',
        eventId: 'evt_1',
      }),
    ).not.toBe(key);
    // Fronteira ambígua não colide.
    expect(
      buildOutboundDeliveryIdempotencyKey({ organizationId: 'ab', endpointId: 'c', eventId: 'e' }),
    ).not.toBe(
      buildOutboundDeliveryIdempotencyKey({ organizationId: 'a', endpointId: 'bc', eventId: 'e' }),
    );
  });

  it('tenant/endpoint/evento vazios são recusados (sem entrega anônima)', () => {
    for (const input of [
      { organizationId: '', endpointId: 'ep-1', eventId: 'evt_1' },
      { organizationId: 'org-a', endpointId: '  ', eventId: 'evt_1' },
      { organizationId: 'org-a', endpointId: 'ep-1', eventId: '' },
    ]) {
      expect(() => buildOutboundDeliveryIdempotencyKey(input)).toThrow();
    }
  });

  it('fingerprint estável por ordem de chaves; classificação new/duplicate/conflict', () => {
    const a = fingerprintOutboundPayload({ b: 2, a: { d: [1, 2], c: 'x' } });
    const b = fingerprintOutboundPayload({ a: { c: 'x', d: [1, 2] }, b: 2 });
    expect(a).toBe(b);
    expect(classifyOutboundDelivery(null, a)).toBe('new');
    expect(classifyOutboundDelivery(a, b)).toBe('duplicate');
    expect(classifyOutboundDelivery(a, fingerprintOutboundPayload({ b: 3 }))).toBe('conflict');
    expect(classifyOutboundDelivery('malformado', a)).toBe('conflict');
    expect(() => fingerprintOutboundPayload({ n: Number.NaN })).toThrow();
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => fingerprintOutboundPayload(circular)).toThrow();
  });
});

describe('escopo de tenant da exportação', () => {
  it('where sempre carrega o tenant validado', () => {
    expect(tenantExportWhere(' org-a ')).toEqual({ organizationId: 'org-a' });
    expect(() => tenantExportWhere('')).toThrow();
    expect(() => tenantExportWhere('   ')).toThrow();
  });

  it('linhas do próprio tenant passam; linha estrangeira/sem tenant aborta sem vazar ids', () => {
    const rows = [
      { organizationId: 'org-a', id: 1 },
      { organizationId: 'org-a', id: 2 },
    ];
    expect(assertExportRowsBelongToTenant(rows, 'org-a')).toBe(rows);
    expect(assertExportRowsBelongToTenant([], 'org-a')).toEqual([]);

    let message = '';
    try {
      assertExportRowsBelongToTenant(
        [{ organizationId: 'org-a' }, { organizationId: 'org-secreta' }, {}],
        'org-a',
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('2 row(s) outside tenant scope');
    expect(message).not.toContain('org-secreta');
  });
});
