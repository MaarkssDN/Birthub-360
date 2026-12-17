import { describe, expect, it } from 'vitest';
import { idempotencyKey } from '../../../../src/lib/resilience/idempotency.js';

describe('idempotencyKey (Agente 24 — Ivo)', () => {
  const base = { organizationId: 'org-a', entity: 'lead', entityId: 'lead-1', version: 3 };

  it('é determinística e não expõe tenant legível', () => {
    expect(idempotencyKey(base)).toBe(idempotencyKey({ ...base }));
    expect(idempotencyKey(base)).toMatch(/^idem_[a-f0-9]{64}$/);
    expect(idempotencyKey(base)).not.toContain('org-a');
  });

  it('difere por tenant, versão e operação', () => {
    expect(idempotencyKey(base)).not.toBe(idempotencyKey({ ...base, organizationId: 'org-b' }));
    expect(idempotencyKey(base)).not.toBe(idempotencyKey({ ...base, version: 4 }));
    expect(idempotencyKey(base)).not.toBe(idempotencyKey({ ...base, operation: 'sync' }));
  });

  it('separador em parte não forja chave de outro tenant', () => {
    const forged = idempotencyKey({
      organizationId: 'org-a:lead',
      entity: 'x',
      entityId: 'lead-1',
      version: 3,
    });
    expect(forged).not.toBe(idempotencyKey(base));
  });

  it('parte obrigatória vazia é fail-closed', () => {
    expect(() => idempotencyKey({ ...base, organizationId: ' ' })).toThrow('organizationId');
    expect(() => idempotencyKey({ ...base, entityId: '' })).toThrow('entityId');
  });
});
