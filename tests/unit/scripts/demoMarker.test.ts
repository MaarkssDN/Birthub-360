import { describe, expect, it } from 'vitest';
import {
  DEMO_SYNTHETIC_MARKER,
  assertDemoOrgIsolated,
  demoEmail,
  demoLabel,
  isDemoLabelled,
} from '../../../scripts/lib/demoMarker.js';

// B-06 (Agente 14 — Bia): identificação visível + isolamento anti-mistura.
describe('demoMarker (B-06)', () => {
  it('marca o campo visível uma única vez', () => {
    expect(demoLabel('Empresa Exemplo')).toBe(`${DEMO_SYNTHETIC_MARKER} Empresa Exemplo`);
    expect(demoLabel(demoLabel('Empresa Exemplo'))).toBe(
      `${DEMO_SYNTHETIC_MARKER} Empresa Exemplo`,
    );
    expect(isDemoLabelled(demoLabel('X'))).toBe(true);
    expect(isDemoLabelled('Empresa Exemplo')).toBe(false);
    expect(isDemoLabelled(null)).toBe(false);
    expect(isDemoLabelled(undefined)).toBe(false);
  });

  it('e-mail demo só em domínio reservado .invalid', () => {
    expect(demoEmail('Admin Demo 01')).toBe('admin-demo-01@exemplo.invalid');
    expect(() => demoEmail('   ')).toThrow(/B-06/);
  });

  it('tenant demo isolado passa; organização misturada recusa', () => {
    const base = { organizationId: 'org-demo-1', otherUserCount: 0, nonDemoCompanyCount: 0 };
    expect(() => assertDemoOrgIsolated(base, {})).not.toThrow();
    expect(() => assertDemoOrgIsolated({ ...base, otherUserCount: 2 }, {})).toThrow(/B-06/);
    expect(() => assertDemoOrgIsolated({ ...base, nonDemoCompanyCount: 1 }, {})).toThrow(
      /não é um tenant demo isolado/,
    );
  });

  it('só a confirmação do ID exato libera a mistura — genérico não vale', () => {
    const mixed = { organizationId: 'org-demo-1', otherUserCount: 1, nonDemoCompanyCount: 0 };
    expect(() =>
      assertDemoOrgIsolated(mixed, { SEED_VIDEO_DEMO_CONFIRM_ORG_ID: 'org-demo-1' }),
    ).not.toThrow();
    expect(() =>
      assertDemoOrgIsolated(mixed, { SEED_VIDEO_DEMO_CONFIRM_ORG_ID: 'true' }),
    ).toThrow(/B-06/);
    expect(() =>
      assertDemoOrgIsolated(mixed, { SEED_VIDEO_DEMO_CONFIRM_ORG_ID: 'outra-org' }),
    ).toThrow(/B-06/);
  });
});
