import { describe, expect, it } from 'vitest';
import { validateOutboundEndpointUrl } from './endpointUrl.js';
import { validateOutboundEnvelope } from './envelope.js';
import { planExportColumns } from './exportColumns.js';
import { signExportDownloadToken } from './exportJob.js';
import { fingerprintOutboundPayload } from './idempotency.js';
import { signOutboundWebhookBody } from './signing.js';

const SECRET = 'segredo-de-teste-com-mais-de-16-chars';
const NOW_S = 1_767_000_000;
const envelope = {
  id: 'evt_1',
  type: 'lead.created',
  timestamp: '2026-12-20T00:00:00.000Z',
  organizationId: 'org-1',
  data: { leadId: 'lead-1' },
};

describe('cobertura delta export — ramos fail-closed', () => {
  it('envelope: tenant esperado ausente, type ausente e payload circular', () => {
    expect(
      validateOutboundEnvelope({
        envelope,
        expectedOrganizationId: '  ',
        subscribedEvents: ['*'],
      }),
    ).toEqual({ ok: false, reason: 'expected organizationId missing' });
    expect(
      validateOutboundEnvelope({
        envelope: { ...envelope, type: '' },
        expectedOrganizationId: 'org-1',
        subscribedEvents: ['*'],
      }),
    ).toEqual({ ok: false, reason: 'envelope type missing' });
    const circular: Record<string, unknown> = { ...envelope };
    circular.data = circular;
    expect(
      validateOutboundEnvelope({
        envelope: circular,
        expectedOrganizationId: 'org-1',
        subscribedEvents: ['*'],
      }),
    ).toEqual({ ok: false, reason: 'envelope is not JSON-serializable' });
  });

  it('endpointUrl: v4-mapped dotted e IPv6 público', () => {
    expect(validateOutboundEndpointUrl('https://[::ffff:127.0.0.1]/hook').ok).toBe(false);
    expect(validateOutboundEndpointUrl('https://[::ffff:8.8.8.8]/hook').ok).toBe(true);
    expect(validateOutboundEndpointUrl('https://[2606:4700:4700::1111]/hook').ok).toBe(true);
  });

  it('exportColumns: chave inválida no catálogo lança', () => {
    expect(() => planExportColumns({ catalog: [{ key: '1invalida' }] })).toThrow(
      'Invalid export column in catalog: 1invalida',
    );
  });

  it('idempotency: tipo não suportado no fingerprint lança', () => {
    expect(() => fingerprintOutboundPayload({ fn: () => 1 })).toThrow(
      'Payload fingerprint: unsupported type function',
    );
  });

  it('signing: corpo não-string lança', () => {
    expect(() =>
      signOutboundWebhookBody({
        body: 42 as unknown as string,
        secret: SECRET,
        timestampSeconds: NOW_S,
      }),
    ).toThrow('Outbound webhook body must be the exact serialized string being sent');
  });

  it('exportJob: expiração não-inteira lança', () => {
    expect(() =>
      signExportDownloadToken({
        secret: SECRET,
        organizationId: 'org-1',
        jobId: 'job-1',
        expiresAtSeconds: NOW_S + 0.5,
        nowSeconds: NOW_S,
      }),
    ).toThrow('Export download expiry must be unix seconds');
  });
});
