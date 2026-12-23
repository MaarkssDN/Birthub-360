import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'ModuleAgentWidget.tsx'),
  'utf8',
);

describe('ModuleAgentWidget status ativo no nome acessível (id4132)', () => {
  it('aria-label do botão flutuante inclui o status ativo, não só cor/hover', () => {
    expect(source).toContain('aria-label={`Abrir copiloto ${agent.name} — copiloto IA ativo`}');
  });

  it('dot verde de presença é decorativo (aria-hidden)', () => {
    expect(source).toMatch(/aria-hidden="true"\s*\n\s*className="absolute -top-0\.5 -right-0\.5[^"]*bg-green-500/);
  });

  it('dot pulsante junto ao contextMsg é decorativo (aria-hidden)', () => {
    expect(source).toContain(
      '<span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />',
    );
  });
});
