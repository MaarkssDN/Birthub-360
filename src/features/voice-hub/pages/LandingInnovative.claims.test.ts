import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guarda de regressão da decisão de oferta (Marcelo, 2026-12-11): a landing
 * viva só divulga capacidade disponível ao cliente hoje. Varredura de fonte
 * porque a página é pesada (framer-motion/3D) para render em jsdom; o que se
 * protege aqui é o texto comercial, não o layout.
 */
const source = readFileSync(
  join(process.cwd(), 'src/features/voice-hub/pages/LandingInnovative.tsx'),
  'utf8',
);

describe('LandingInnovative — claims honestos (Lena 65)', () => {
  it.each(['99.98', '24/7', 'sem supervisão humana', 'LiveKit', 'ElevenLabs', '50+ Integrações'])(
    'não anuncia capacidade indisponível: %s',
    (claim) => {
      expect(source).not.toContain(claim);
    },
  );

  it('declara supervisão humana dos agentes', () => {
    expect(source).toContain('com supervisão humana');
  });
});
