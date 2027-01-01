import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('src/features/landing/v2/Landing360V2.tsx', 'utf8');

describe('Landing360V2 CTAs', () => {
  it('usa Link endereçável para /login nos cinco CTAs', () => {
    expect(source.match(/<Link to="\/login">/g)).toHaveLength(5);
    for (const label of [
      'Entrar',
      'Começar agora',
      'Explorar a plataforma',
      'Falar com vendas',
      'Criar minha conta',
    ]) {
      expect(source).toContain(label);
    }
  });

  it('preserva o visual via Button asChild e não navega por onClick', () => {
    expect(source.match(/<Button[^>]*\basChild\b/g)).toHaveLength(5);
    expect(source).not.toContain('useNavigate');
    expect(source).not.toContain("navigate('/login')");
  });
});
