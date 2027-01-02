import { describe, expect, it } from 'vitest';
import {
  assertDemoTenant,
  assertRealDataAllowed,
  assertSideEffectAllowed,
  classifyTenant,
  demoBanner,
  demoConversionPlan,
  demoExpiresAt,
  exportWatermark,
  isDemoExpired,
  purgeEligible,
  sideEffectPolicy,
} from '../../../scripts/lib/demoMode.js';
import {
  conflictingTenantFixture,
  demoByMarkerOnlyFixture,
  demoTenantFixture,
  realTenantFixture,
  unknownTenantFixture,
} from '../../fixtures/demoTenant.js';

// N74 (Agente 14 — Bia): modo demo isolado e identificado (§25, B-06).
describe('demoMode (N74)', () => {
  it('classifica demo por flag ou por marcador visível', () => {
    expect(classifyTenant(demoTenantFixture)).toBe('demo');
    expect(classifyTenant(demoByMarkerOnlyFixture)).toBe('demo');
    expect(classifyTenant(realTenantFixture)).toBe('real');
  });

  it('sem prova não chuta: desconhecido e conflito ficam desconhecidos', () => {
    expect(classifyTenant(unknownTenantFixture)).toBe('desconhecido');
    expect(classifyTenant(conflictingTenantFixture)).toBe('desconhecido');
    expect(classifyTenant({})).toBe('desconhecido');
    expect(classifyTenant({ organizationName: null, isDemoFlag: null })).toBe('desconhecido');
  });

  it('operação demo só em tenant demo; dado real só em tenant real', () => {
    expect(() => assertDemoTenant(demoTenantFixture, 'reset-demo')).not.toThrow();
    expect(() => assertDemoTenant(realTenantFixture, 'reset-demo')).toThrow(/N74\/B-06/);
    expect(() => assertDemoTenant(unknownTenantFixture, 'seed-demo')).toThrow(/N74\/B-06/);
    expect(() => assertRealDataAllowed(realTenantFixture, 'importar-crm')).not.toThrow();
    expect(() => assertRealDataAllowed(demoTenantFixture, 'importar-crm')).toThrow(/N74\/B-06/);
    expect(() => assertRealDataAllowed(unknownTenantFixture, 'importar-crm')).toThrow(/N74\/B-06/);
  });

  it('efeito externo em demo é simulado, nunca enviado; desconhecido bloqueia', () => {
    for (const effect of ['email', 'whatsapp', 'webhook-saida', 'cobranca', 'sync-crm-externo', 'push'] as const) {
      expect(sideEffectPolicy('demo', effect)).toBe('simulado');
      expect(sideEffectPolicy('desconhecido', effect)).toBe('bloqueado');
      expect(sideEffectPolicy('real', effect)).toBe('permitido');
    }
    expect(sideEffectPolicy('demo', 'interno')).toBe('permitido');
    expect(assertSideEffectAllowed(demoTenantFixture, 'email')).toBe('simulado');
    expect(() => assertSideEffectAllowed(unknownTenantFixture, 'whatsapp')).toThrow(/N74\/B-06/);
  });

  it('identificação visível: banner e marca d’água fora do tenant real', () => {
    expect(demoBanner(realTenantFixture)).toBeNull();
    expect(exportWatermark(realTenantFixture)).toBeNull();
    expect(demoBanner(demoTenantFixture)?.title).toMatch(/demonstração/i);
    expect(demoBanner(unknownTenantFixture)?.classification).toBe('desconhecido');
    expect(exportWatermark(demoTenantFixture)).toMatch(/FICTÍCIOS/);
    expect(exportWatermark(unknownTenantFixture)).toMatch(/NÃO CLASSIFICADO/);
  });

  it('ciclo de vida: expiração e expurgo só de demo vencido', () => {
    const created = new Date('2027-01-01T00:00:00Z');
    expect(demoExpiresAt(created, 14).toISOString()).toBe('2027-01-15T00:00:00.000Z');
    expect(isDemoExpired(created, new Date('2027-01-14T00:00:00Z'))).toBe(false);
    expect(isDemoExpired(created, new Date('2027-01-15T00:00:00Z'))).toBe(true);
    expect(() => demoExpiresAt(created, 0)).toThrow(/N74\/B-06/);

    const later = new Date('2027-02-01T00:00:00Z');
    expect(purgeEligible(demoTenantFixture, created, later)).toBe(true);
    expect(purgeEligible(realTenantFixture, created, later)).toBe(false);
    expect(purgeEligible(unknownTenantFixture, created, later)).toBe(false);
    expect(purgeEligible(demoTenantFixture, created, new Date('2027-01-10T00:00:00Z'))).toBe(false);
  });

  it('conversão nunca é só tirar o marcador: expurgo vem antes', () => {
    const same = demoConversionPlan('mesmo-tenant');
    expect(same.indexOf('expurgar-dados-ficticios')).toBeLessThan(
      same.indexOf('remover-marcador-apos-expurgo'),
    );
    expect(demoConversionPlan('tenant-novo')[0]).toBe('criar-tenant-real-novo');
  });
});
