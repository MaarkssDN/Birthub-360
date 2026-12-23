import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(join(process.cwd(), 'src/components/ui/Carousel.tsx'), 'utf8');

describe('Carousel — setas disabled com motivo (id3783)', () => {
  it('seta anterior disabled segue visível com motivo no aria-label e title', () => {
    expect(source).toContain('Slide anterior indisponível: já está no primeiro slide');
    expect(source).toContain("title={!canPrev && !loop ? 'Já está no primeiro slide' : undefined}");
  });

  it('seta próxima disabled segue visível com motivo no aria-label e title', () => {
    expect(source).toContain('Próximo slide indisponível: já está no último slide');
    expect(source).toContain("title={!canNext && !loop ? 'Já está no último slide' : undefined}");
  });

  it('nenhuma seta some com opacity-0 nem perde o title com pointer-events-none', () => {
    expect(source).not.toContain('disabled:opacity-0');
    expect(source).not.toContain('disabled:pointer-events-none');
    expect(source.match(/disabled:cursor-not-allowed disabled:opacity-40/g)).toHaveLength(2);
  });

  it('ícones das setas são decorativos', () => {
    expect(source).toContain('<ChevronLeft className="h-5 w-5" aria-hidden="true" />');
    expect(source).toContain('<ChevronRight className="h-5 w-5" aria-hidden="true" />');
  });
});
