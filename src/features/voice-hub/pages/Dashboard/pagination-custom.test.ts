import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const billing = readFileSync('src/features/voice-hub/pages/Dashboard/Billing.tsx', 'utf8');
const org = readFileSync('src/features/voice-hub/pages/Dashboard/Organization.tsx', 'utf8');
describe('paginação custom voice-hub', () => {
  it('nav rotulada + status anunciado', () => {
    expect(billing).toContain('aria-label="Paginação de lançamentos"');
    expect(org).toContain('aria-label="Paginação de eventos de auditoria"');
    expect(billing).toContain('<span role="status"');
    expect(org).toContain('<span role="status"');
  });
  it('motivo disabled primeira/última', () => {
    for (const src of [billing, org]) {
      expect(src).toContain('indisponível: primeira página');
      expect(src).toContain('indisponível: última página');
    }
  });
});
