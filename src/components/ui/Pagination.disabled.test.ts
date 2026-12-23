import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(join(process.cwd(), 'src/components/ui/Pagination.tsx'), 'utf8');

describe('Pagination — botões disabled com motivo (id3783)', () => {
  it('motivo distingue fronteira de página de carregamento', () => {
    expect(source).toContain("? 'carregando dados'");
    expect(source).toContain("? 'já está na primeira página'");
    expect(source).toContain("? 'já está na última página'");
  });

  it('primeira/anterior disabled expõem o motivo no aria-label e title', () => {
    expect(source).toContain('`Primeira página indisponível: ${firstDisabledReason}`');
    expect(source).toContain('`Anterior indisponível: ${firstDisabledReason}`');
    expect(source.match(/firstDisabledReason \? `Indisponível: \$\{firstDisabledReason\}`/g)).toHaveLength(2);
  });

  it('próxima/última disabled expõem o motivo no aria-label e title', () => {
    expect(source).toContain('`Próxima indisponível: ${lastDisabledReason}`');
    expect(source).toContain('`Última página indisponível: ${lastDisabledReason}`');
    expect(source.match(/lastDisabledReason \? `Indisponível: \$\{lastDisabledReason\}`/g)).toHaveLength(2);
  });

  it('habilitado mantém nome acessível sem motivo e opacity-40 segue só visual', () => {
    expect(source).toContain(": 'Primeira página'");
    expect(source).toContain(": 'Última página'");
    expect(source.match(/disabled:opacity-40 disabled:cursor-not-allowed/g)).toHaveLength(4);
    expect(source).not.toContain('disabled:pointer-events-none');
  });
});
