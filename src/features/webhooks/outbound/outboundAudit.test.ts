import { describe, expect, it } from 'vitest';
import { activeVerificationSecrets, planSecretRotation } from './secretRotation.js';
import {
  assertExportArtifactKeyBelongsToTenant,
  buildExportArtifactKey,
  exportContentDisposition,
} from './artifactKey.js';
import { buildDeliveryAuditRecord } from './deliveryAudit.js';
import { activeVerificationSecrets, planSecretRotation } from './secretRotation.js';

const OLD = 'segredo-antigo-com-mais-de-16';
const NEW = 'segredo-novo-com-mais-de-16-chars';
const NOW = 1_767_000_000_000;

describe('rotação de segredo', () => {
  it('assina com o novo, verifica com ambos na graça e aposenta o antigo', () => {
    const plan = planSecretRotation({
      currentSecret: OLD,
      nextSecret: NEW,
      nowMs: NOW,
      graceMs: 60_000,
    });
    expect(plan.signingSecret).toBe(NEW);
    expect(activeVerificationSecrets(plan, NOW + 59_999)).toEqual([NEW, OLD]);
    expect(activeVerificationSecrets(plan, NOW + 60_000)).toEqual([NEW]);
  });

  it('recusa segredo igual/fraco e limita a graça ao teto', () => {
    expect(() => planSecretRotation({ currentSecret: OLD, nextSecret: OLD, nowMs: NOW })).toThrow();
    expect(() =>
      planSecretRotation({ currentSecret: OLD, nextSecret: 'curto', nowMs: NOW }),
    ).toThrow();
    const plan = planSecretRotation({
      currentSecret: OLD,
      nextSecret: NEW,
      nowMs: NOW,
      graceMs: 365 * 24 * 3_600_000,
    });
    expect(plan.previousValidUntilMs).toBe(NOW + 7 * 24 * 3_600_000);
  });
});

describe('chave de artefato de exportação', () => {
  it('constrói e confere chave do tenant', () => {
    const key = buildExportArtifactKey({
      organizationId: 'org-a',
      jobId: 'job-1',
      filename: 'leads.csv',
    });
    expect(key).toBe('exports/org-a/job-1/leads.csv');
    expect(assertExportArtifactKeyBelongsToTenant(key, 'org-a')).toEqual({
      jobId: 'job-1',
      filename: 'leads.csv',
    });
  });

  it('chave de outro tenant, traversal e formato torto falham fechado', () => {
    expect(() =>
      assertExportArtifactKeyBelongsToTenant('exports/org-b/job-1/leads.csv', 'org-a'),
    ).toThrow();
    expect(() =>
      buildExportArtifactKey({ organizationId: 'org-a', jobId: '../org-b', filename: 'x.csv' }),
    ).toThrow();
    expect(() =>
      buildExportArtifactKey({ organizationId: 'org/a', jobId: 'job-1', filename: 'x.csv' }),
    ).toThrow();
    expect(() => assertExportArtifactKeyBelongsToTenant('exports/org-a/job-1', 'org-a')).toThrow();
    expect(() =>
      assertExportArtifactKeyBelongsToTenant('exports/org-a/job-1/../../segredo', 'org-a'),
    ).toThrow();
  });

  it('Content-Disposition sem CRLF/aspas/barra nem acento', () => {
    expect(exportContentDisposition('relatório final.csv')).toBe(
      'attachment; filename="relatorio_final.csv"',
    );
    const evil = exportContentDisposition('x.csv"\r\nSet-Cookie: a=b');
    expect(evil).not.toContain('\r');
    expect(evil).not.toContain('\n');
    expect(evil).not.toContain('Set-Cookie:');
    expect(exportContentDisposition('')).toBe('attachment; filename="export.csv"');
    expect(exportContentDisposition('../../etc/passwd')).not.toContain('/');
  });
});

describe('auditoria de tentativa de entrega', () => {
  const base = {
    organizationId: 'org-a',
    endpointId: 'ep-1',
    eventId: 'evt_1',
    attempt: 2,
    startedAtMs: NOW,
    finishedAtMs: NOW + 250,
  };

  it('classifica pela mesma regra do retry e mede duração', () => {
    expect(buildDeliveryAuditRecord({ ...base, httpStatus: 200 })).toMatchObject({
      outcome: 'delivered',
      durationMs: 250,
      attempt: 2,
      error: null,
    });
    expect(buildDeliveryAuditRecord({ ...base, httpStatus: 429 }).outcome).toBe('retryable');
    expect(buildDeliveryAuditRecord({ ...base, httpStatus: 404 }).outcome).toBe('permanent');
    expect(buildDeliveryAuditRecord({ ...base, errorKind: 'tls' }).outcome).toBe('permanent');
    expect(buildDeliveryAuditRecord({ ...base, errorKind: 'timeout' }).outcome).toBe('retryable');
  });

  it('erro é redigido/truncado, relógio torto não gera duração negativa', () => {
    const record = buildDeliveryAuditRecord({
      ...base,
      errorKind: 'network',
      error: new Error(`falhou ${'x'.repeat(900)}`),
      startedAtMs: NOW + 1_000,
      finishedAtMs: NOW,
    });
    expect(record.durationMs).toBe(0);
    expect(record.error?.length).toBeLessThanOrEqual(512);
    expect(() => buildDeliveryAuditRecord({ ...base, organizationId: '' })).toThrow();
    expect(() => buildDeliveryAuditRecord({ ...base, eventId: ' ' })).toThrow();
  });
});
