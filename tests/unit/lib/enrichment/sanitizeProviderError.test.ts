import { describe, it, expect } from 'vitest';
import { sanitizeProviderError } from '@/lib/enrichment/sanitizeProviderError';

describe('sanitizeProviderError (58 ELISA, 7ª frente)', () => {
  it('mascara credencial, e-mail e documento; limita tamanho', () => {
    const out = sanitizeProviderError(
      'api_key=segredo123 falhou para contato@empresa.com.br CNPJ 11.222.333/0001-81 ' + 'x'.repeat(300),
    );
    expect(out).not.toContain('segredo123');
    expect(out).not.toContain('contato@empresa.com.br');
    expect(out).not.toContain('11.222.333');
    expect(out.length).toBeLessThanOrEqual(150);
  });
});
