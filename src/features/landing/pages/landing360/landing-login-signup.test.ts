import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(path.resolve(__dirname, 'Landing360Login.tsx'), 'utf8');

describe('Landing360Login signup (gap id3737)', () => {
  it('login-name é required, com asterisco visual e erro associado', () => {
    const nameInput = source.slice(source.indexOf('id="login-name"'));
    const block = nameInput.slice(0, nameInput.indexOf('/>'));
    expect(block).toContain('required');
    expect(block).toContain('aria-invalid={Boolean(errorMessage)}');
    expect(block).toContain("aria-describedby={errorMessage ? 'auth-error-message' : undefined}");
    expect(source).toContain('Nome Completo <span aria-hidden="true">*</span>');
  });

  it('medidor de força da senha é associado ao input via aria-describedby', () => {
    expect(source).toContain('<div id="password-strength"');
    expect(source).toContain("password.length > 0 ? 'password-strength' : null");
    expect(source).toContain("errorMessage ? 'auth-error-message' : null");
    // barras são decorativas; o nível textual (Fraca/Média/Forte/Excelente) é o conteúdo lido
    expect(source).toContain(
      'aria-hidden="true"\n                          className="grid grid-cols-4',
    );
  });
});
