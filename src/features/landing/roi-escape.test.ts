import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const roi = readFileSync(
  join(process.cwd(), 'src/features/landing/components/RoiSimulatorModal.tsx'),
  'utf8',
);
const spotlight = readFileSync(
  join(
    process.cwd(),
    'src/features/landing/luxury/components/SpotlightCard.tsx',
  ),
  'utf8',
);

describe('RoiSimulatorModal Escape', () => {
  it('fecha uma única vez: só o listener de window trata Escape', () => {
    expect(roi.match(/e\.key === 'Escape'/g)).toHaveLength(1);
    expect(roi).toContain("window.addEventListener('keydown'");
    expect(roi).not.toContain('onKeyDown=');
  });
});

describe('SpotlightCard teclado', () => {
  it('ignora keydown repetido ao segurar Enter/Espaço', () => {
    expect(spotlight).toContain('!e.repeat');
  });
});
