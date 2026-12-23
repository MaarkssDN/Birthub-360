import { describe, expect, it } from 'vitest';
import { validateOutboundEndpointUrl } from './endpointUrl.js';
import { validateOutboundEnvelope } from './envelope.js';
import {
  createExportJob,
  signExportDownloadToken,
  transitionExportJob,
  verifyExportDownloadToken,
} from './exportJob.js';
import { validateOutboundEnvelope } from './envelope.js';

const SECRET = 'segredo-de-teste-com-mais-de-16-chars';
const NOW_S = 1_767_000_000;
const NOW_MS = NOW_S * 1_000;

describe('validateOutboundEndpointUrl', () => {
  it('aceita https público e normaliza', () => {
    expect(validateOutboundEndpointUrl('https://hooks.exemplo.com.br/webhook')).toEqual({
      ok: true,
      normalizedUrl: 'https://hooks.exemplo.com.br/webhook',
    });
    expect(validateOutboundEndpointUrl('https://8.8.8.8/hook').ok).toBe(true);
  });

  it('recusa esquema, credencial embutida e fragmento', () => {
    expect(validateOutboundEndpointUrl('http://hooks.exemplo.com/hook').ok).toBe(false);
    expect(
      validateOutboundEndpointUrl('http://hooks.exemplo.com/hook', { allowHttp: true }).ok,
    ).toBe(true);
    expect(validateOutboundEndpointUrl('https://user:pass@hooks.exemplo.com/hook').ok).toBe(false);
    expect(validateOutboundEndpointUrl('https://hooks.exemplo.com/hook#frag').ok).toBe(false);
    expect(validateOutboundEndpointUrl('nao-e-url').ok).toBe(false);
  });

  it('recusa privado/reservado/metadata/interno em todas as grafias', () => {
    for (const url of [
      'https://127.0.0.1/hook',
      'https://10.0.0.5/hook',
      'https://172.16.0.9/hook',
      'https://192.168.1.10/hook',
      'https://169.254.169.254/latest/meta-data',
      'https://100.64.0.1/hook',
      'https://198.18.0.1/hook',
      'https://203.0.113.10/hook',
      'https://localhost/hook',
      'https://api.local/hook',
      'https://servico.internal/hook',
      'https://intranet/hook',
      'https://[::1]/hook',
      'https://[::]/hook',
      'https://[fe80::1]/hook',
      'https://[fd00::1]/hook',
      'https://[ff02::1]/hook',
      'https://[2001:db8::1]/hook',
      'https://[::ffff:127.0.0.1]/hook',
      'https://[::ffff:7f00:1]/hook',
    ]) {
      expect(validateOutboundEndpointUrl(url).ok, url).toBe(false);
    }
  });
});

describe('export job assíncrono', () => {
  it('fluxo feliz queued->running->ready->expired, imutável', () => {
    const job = createExportJob({ id: 'job-1', organizationId: 'org-a', nowMs: NOW_MS });
    const running = transitionExportJob(job, 'running', { nowMs: NOW_MS + 1 });
    const ready = transitionExportJob(running, 'ready', {
      nowMs: NOW_MS + 2,
      artifactKey: 'org-a/job-1.csv',
      expiresAtMs: NOW_MS + 60_000,
    });
    expect(job.state).toBe('queued');
    expect(ready.state).toBe('ready');
    expect(transitionExportJob(ready, 'expired', { nowMs: NOW_MS + 60_000 }).state).toBe('expired');
  });

  it('transições inválidas e ready sem artefato/expiração lançam', () => {
    const job = createExportJob({ id: 'job-1', organizationId: 'org-a', nowMs: NOW_MS });
    expect(() => transitionExportJob(job, 'ready', { nowMs: NOW_MS })).toThrow();
    expect(() => transitionExportJob(job, 'expired', { nowMs: NOW_MS })).toThrow();
    const running = transitionExportJob(job, 'running', { nowMs: NOW_MS });
    expect(() => transitionExportJob(running, 'ready', { nowMs: NOW_MS })).toThrow();
    expect(() =>
      transitionExportJob(running, 'ready', {
        nowMs: NOW_MS,
        artifactKey: 'k',
        expiresAtMs: NOW_MS - 1,
      }),
    ).toThrow();
    const cancelled = transitionExportJob(job, 'cancelled', { nowMs: NOW_MS });
    expect(() => transitionExportJob(cancelled, 'running', { nowMs: NOW_MS })).toThrow();
    const failed = transitionExportJob(running, 'failed', { nowMs: NOW_MS });
    expect(transitionExportJob(failed, 'queued', { nowMs: NOW_MS }).state).toBe('queued');
    expect(() => createExportJob({ id: '', organizationId: 'org-a', nowMs: NOW_MS })).toThrow();
    expect(() => createExportJob({ id: 'j', organizationId: ' ', nowMs: NOW_MS })).toThrow();
  });

  it('não expira antes da hora', () => {
    const job = createExportJob({ id: 'job-1', organizationId: 'org-a', nowMs: NOW_MS });
    const ready = transitionExportJob(
      transitionExportJob(job, 'running', { nowMs: NOW_MS }),
      'ready',
      {
        nowMs: NOW_MS,
        artifactKey: 'k',
        expiresAtMs: NOW_MS + 60_000,
      },
    );
    expect(() => transitionExportJob(ready, 'expired', { nowMs: NOW_MS + 1_000 })).toThrow();
  });
});

describe('token de download assinado', () => {
  it('válido para o tenant/job certos dentro do TTL', () => {
    const token = signExportDownloadToken({
      secret: SECRET,
      organizationId: 'org-a',
      jobId: 'job-1',
      expiresAtSeconds: NOW_S + 3_600,
      nowSeconds: NOW_S,
    });
    expect(token).toMatch(/^v1\.\d+\.[0-9a-f]{64}$/);
    expect(
      verifyExportDownloadToken({
        secret: SECRET,
        organizationId: 'org-a',
        jobId: 'job-1',
        token,
        nowSeconds: NOW_S + 10,
      }),
    ).toBe(true);
  });

  it('outro tenant, outro job, expirado ou adulterado falham', () => {
    const token = signExportDownloadToken({
      secret: SECRET,
      organizationId: 'org-a',
      jobId: 'job-1',
      expiresAtSeconds: NOW_S + 3_600,
      nowSeconds: NOW_S,
    });
    const base = { secret: SECRET, token, nowSeconds: NOW_S };
    expect(verifyExportDownloadToken({ ...base, organizationId: 'org-b', jobId: 'job-1' })).toBe(
      false,
    );
    expect(verifyExportDownloadToken({ ...base, organizationId: 'org-a', jobId: 'job-2' })).toBe(
      false,
    );
    expect(
      verifyExportDownloadToken({
        ...base,
        organizationId: 'org-a',
        jobId: 'job-1',
        nowSeconds: NOW_S + 3_600,
      }),
    ).toBe(false);
    expect(
      verifyExportDownloadToken({
        ...base,
        organizationId: 'org-a',
        jobId: 'job-1',
        token: 'v1.1.abc',
      }),
    ).toBe(false);
  });

  it('emissão recusa TTL acima do teto, expirado e segredo fraco', () => {
    const base = { secret: SECRET, organizationId: 'org-a', jobId: 'job-1', nowSeconds: NOW_S };
    expect(() =>
      signExportDownloadToken({ ...base, expiresAtSeconds: NOW_S + 24 * 3_600 + 1 }),
    ).toThrow();
    expect(() => signExportDownloadToken({ ...base, expiresAtSeconds: NOW_S })).toThrow();
    expect(() =>
      signExportDownloadToken({ ...base, secret: 'curto', expiresAtSeconds: NOW_S + 60 }),
    ).toThrow();
  });
});

describe('validateOutboundEnvelope', () => {
  const envelope = {
    id: 'evt_1',
    type: 'lead.created',
    timestamp: new Date(NOW_MS).toISOString(),
    organizationId: 'org-a',
    data: { leadId: 'lead-1' },
  };

  it('envelope íntegro do tenant assinante passa com tamanho medido', () => {
    const result = validateOutboundEnvelope({
      envelope,
      expectedOrganizationId: 'org-a',
      subscribedEvents: ['lead.created'],
    });
    expect(result.ok).toBe(true);
    expect(result.bodyBytes).toBeGreaterThan(0);
    expect(
      validateOutboundEnvelope({
        envelope,
        expectedOrganizationId: 'org-a',
        subscribedEvents: ['*'],
      }).ok,
    ).toBe(true);
  });

  it('tenant divergente, evento não assinado e campos ausentes falham fechado', () => {
    expect(
      validateOutboundEnvelope({
        envelope,
        expectedOrganizationId: 'org-b',
        subscribedEvents: ['*'],
      }).ok,
    ).toBe(false);
    expect(
      validateOutboundEnvelope({
        envelope,
        expectedOrganizationId: 'org-a',
        subscribedEvents: ['deal.won'],
      }).ok,
    ).toBe(false);
    expect(
      validateOutboundEnvelope({
        envelope: { ...envelope, id: '' },
        expectedOrganizationId: 'org-a',
        subscribedEvents: ['*'],
      }).ok,
    ).toBe(false);
    expect(
      validateOutboundEnvelope({
        envelope: { ...envelope, timestamp: 'ontem' },
        expectedOrganizationId: 'org-a',
        subscribedEvents: ['*'],
      }).ok,
    ).toBe(false);
  });

  it('corpo acima do teto é recusado com o tamanho medido', () => {
    const big = { ...envelope, data: { blob: 'x'.repeat(5_000) } };
    const result = validateOutboundEnvelope({
      envelope: big,
      expectedOrganizationId: 'org-a',
      subscribedEvents: ['*'],
      maxBodyBytes: 1_024,
    });
    expect(result.ok).toBe(false);
    expect(result.bodyBytes).toBeGreaterThan(1_024);
  });
});
