import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('landing form error aria (Leo 36)', () => {
  it('Impeccable auth error has id/alert and fields reference it', () => {
    const s = read('src/features/landing/pages/Landing360Impeccable.tsx');
    expect(s).toContain('id="landing-auth-error" role="alert"');
    expect(s.match(/aria-describedby=\{err \? 'landing-auth-error'/g)).toHaveLength(4);
    expect(s.match(/aria-invalid=\{Boolean\(err\)\}/g)).toHaveLength(4);
  });
  it('Act6 and PublicPage lead errors are referenced by required fields', () => {
    const act6 = read('src/features/landing/luxury/components/Act6PrivatePortal.tsx');
    expect(act6).toContain('id="portal-form-error"');
    expect(act6.match(/'portal-form-error'/g)).toHaveLength(4);
    const pub = read('src/features/landing/pages/landing360/Landing360PublicPage.tsx');
    expect(pub).toContain('id="lead-form-error"');
    expect(pub.match(/'lead-form-error'/g)).toHaveLength(3);
  });
  it('Login reference pattern remains intact', () => {
    const login = read('src/features/landing/pages/landing360/Landing360Login.tsx');
    expect(login).toContain('id="auth-error-message"');
    expect(login.match(/aria-describedby=\{errorMessage \? 'auth-error-message'/g)).toHaveLength(3);
  });
});
