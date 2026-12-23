import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(join(process.cwd(), 'src/components/ui/Carousel.tsx'), 'utf8');

describe('Carousel — pausa autoplay, dots 44px e semântica (id3722)', () => {
  it('pausa no hover e no foco, retoma ao sair', () => {
    expect(source).toContain('onMouseEnter={() => setHoverPaused(true)}');
    expect(source).toContain('onMouseLeave={() => setHoverPaused(false)}');
    expect(source).toContain('onFocus={handleFocus}');
    expect(source).toContain('onBlur={handleBlur}');
    expect(source).toContain('if (autoplayPaused) autoplay.stop()');
    expect(source).toContain('else autoplay.play()');
  });

  it('tem botão pausar/retomar com alvo de 44px quando autoplay ativo', () => {
    expect(source).toContain('data-carousel-pause');
    expect(source).toContain('aria-pressed={userPaused}');
    expect(source).toContain('Pausar reprodução automática');
    expect(source).toContain('Retomar reprodução automática');
  });

  it('dots são botões aria-current com alvo mínimo de 44px, sem role tab', () => {
    expect(source).not.toContain('role="tab"');
    expect(source).not.toContain('role="tablist"');
    expect(source).not.toContain('role="tabpanel"');
    expect(source).toContain("aria-current={idx === selectedIndex ? 'true' : undefined}");
    expect(source).toContain('flex h-11 min-w-11 items-center justify-center');
    expect(source).toContain(
      'Ir para slide ' + '$' + '{idx + 1} de ' + '$' + '{scrollSnaps.length}',
    );
  });

  it('setas com alvo de 44px', () => {
    expect(source.match(/flex h-11 w-11 items-center/g)).toHaveLength(3);
  });
});
