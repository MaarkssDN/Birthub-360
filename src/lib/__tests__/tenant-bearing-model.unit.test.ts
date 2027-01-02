import { describe, expect, it } from 'vitest';
import {
  MODELS_WITH_TENANT_ID,
  isTenantBearingModel,
} from '../tenant-scoping-registry.js';

/**
 * FIX-RLS-10 (Nilo 13, lote 50) — conjunto tenant-bearing do guard fail-closed
 * da extensão global (executeWithRls sem tenant/bypass).
 */
describe('isTenantBearingModel', () => {
  it('model com organizationId é tenant-bearing', () => {
    expect(isTenantBearingModel('Lead')).toBe(true);
    expect(isTenantBearingModel('Company')).toBe(true);
  });

  it('model com tenantId (convenção alternativa) é tenant-bearing', () => {
    expect(MODELS_WITH_TENANT_ID.has('AuditLog')).toBe(true);
    expect(isTenantBearingModel('AuditLog')).toBe(true);
    expect(isTenantBearingModel('DocumentEmbedding')).toBe(true);
  });

  it('model global/catálogo não é tenant-bearing', () => {
    expect(isTenantBearingModel('Plan')).toBe(false);
    expect(isTenantBearingModel('Integration')).toBe(false);
    expect(isTenantBearingModel('Organization')).toBe(false);
  });
});
