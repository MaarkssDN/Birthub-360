import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('GoogleLoginModal dialog aria', () => {
  const src = readFileSync('src/features/auth/components/GoogleLoginModal.tsx', 'utf8');

  it('modal customizado expõe role/aria-modal/labelledby', () => {
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain('aria-labelledby="google-login-modal-title"');
    expect(src).toContain('id="google-login-modal-title"');
  });

  it('Escape fecha o modal', () => {
    expect(src).toContain("event.key === 'Escape'");
  });
});
