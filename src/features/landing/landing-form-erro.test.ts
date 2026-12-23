import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('landing form error association', () => {
  it('Act6/Impeccable/PublicPage error has id + role alert', () => {
    expect(read('./luxury/components/Act6PrivatePortal.tsx')).toContain(
      'id="portal-form-error" role="alert"',
    );
    expect(read('./pages/Landing360Impeccable.tsx')).toContain(
      'id="landing-auth-error" role="alert"',
    );
    expect(read('./pages/landing360/Landing360PublicPage.tsx')).toContain(
      'id="lead-form-error" role="alert"',
    );
  });

  it('inputs reference error via aria-describedby + aria-invalid', () => {
    for (const [file, id] of [
      ['./luxury/components/Act6PrivatePortal.tsx', 'portal-form-error'],
      ['./pages/Landing360Impeccable.tsx', 'landing-auth-error'],
      ['./pages/landing360/Landing360PublicPage.tsx', 'lead-form-error'],
    ] as const) {
      const src = read(file);
      expect(src.match(new RegExp(`aria-describedby=\\{[^}]*'${id}'`, 'g'))?.length).toBe(4);
      expect(src.match(/aria-invalid=/g)?.length).toBeGreaterThanOrEqual(4);
    }
  });
});
