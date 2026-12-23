import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Regressão motion/a11y (Mia 35): vídeo de avatar gerado tem áudio e não
// pode tocar sozinho em loop (WCAG 1.4.2 / 2.2.2) — só pelos controles.
const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'Organization.tsx'),
  'utf8',
);

describe('Organization — vídeo de avatar sem autoplay', () => {
  it('não usa autoPlay nem loop no vídeo do resultado', () => {
    const videoTag = source.match(/<video[\s\S]*?\/>/)?.[0] ?? '';
    expect(videoTag).not.toContain('autoPlay');
    expect(videoTag).not.toMatch(/\bloop\b/);
  });

  it('mantém controles nativos e nome acessível', () => {
    const videoTag = source.match(/<video[\s\S]*?\/>/)?.[0] ?? '';
    expect(videoTag).toContain('controls');
    expect(videoTag).toContain('aria-label="Vídeo de avatar gerado"');
  });
});
