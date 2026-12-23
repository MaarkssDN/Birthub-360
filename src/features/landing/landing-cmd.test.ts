import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const commandCenter = readFileSync(
  join(
    process.cwd(),
    'src/features/landing/pages/landing360/Landing360CommandCenter.tsx',
  ),
  'utf8',
);

describe('⌘ decorativo na landing (id4070)', () => {
  it('botão Automações: glifo ⌘ fora da árvore acessível, nome pelo texto', () => {
    expect(commandCenter).toContain(
      '<span aria-hidden="true">⌘</span> Automações',
    );
    expect(commandCenter).not.toMatch(/^\s+⌘ Automações/m);
  });

  it('ícone dos módulos (inclui ⌘ Orquestração) é decorativo', () => {
    expect(commandCenter).toContain(
      '<span className="b360-ico" aria-hidden="true">{mod.ico}</span>',
    );
  });
});
