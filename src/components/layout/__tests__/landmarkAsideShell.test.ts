import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Landmarks aside/complementary do shell (Noa 31, 18/12/2026): todo painel
 * complementar montado pelo shell precisa de landmark rotulado para
 * navegação por landmarks. O Copiloto IA (AssistantsDock) já era
 * motion.aside complementary rotulado; o Chatbook (FloatingChatbook,
 * painel irmão no mesmo dock) era motion.div sem landmark nem rótulo.
 */
const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) =>
  readFileSync(join(here, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('shell — landmarks aside/complementary rotulados', () => {
  it('Chatbook é aside complementary com aria-label próprio', () => {
    const chatbook = read(
      '../../../features/chatbook/components/FloatingChatbook.tsx',
    );
    expect(chatbook).toMatch(
      /<motion\.aside\s+role="complementary"\s+aria-label="Chatbook — assistente de playbook"/,
    );
    expect(chatbook).toContain('</motion.aside>');
  });

  it('Copiloto IA e drawer mobile seguem complementary rotulados e distintos', () => {
    const dock = read('../AssistantsDock.tsx');
    expect(dock).toMatch(
      /<motion\.aside\s+role="complementary"\s+aria-label="Copiloto IA"/,
    );
    const drawer = read('../MobileNavDrawer.tsx');
    expect(drawer).toMatch(/<aside\s+aria-label="Navegação móvel"/);
  });
});
