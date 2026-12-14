import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG 2.4.11 (foco não obscurecido): widgets fixos no rodapé
// (VoiceCommandWidget/CopilotTrigger/ModuleAgentWidget/AssistantsDock)
// cobriam o elemento focado ao tabular até o fim do conteúdo. A reserva é
// scroll-padding-bottom no contêiner de rolagem (documento e <main>).
const globals = readFileSync('src/styles/globals.css', 'utf8');

describe('FocoNaoObscurecido (WCAG 2.4.11)', () => {
  it('globals reserva faixa inferior p/ foco em html e main', () => {
    expect(globals).toMatch(/html,\s*\n\s*main\s*\{\s*\n\s*scroll-padding-bottom:\s*7\.5rem;/);
  });

  it('reserva cobre bottom-4 (1rem) + botão de 3rem do dock empilhado', () => {
    const match = globals.match(/scroll-padding-bottom:\s*([\d.]+)rem/);
    expect(match).not.toBeNull();
    // 1rem de offset + 2 botões de 3rem + gap ≈ 7.5rem
    expect(Number(match?.[1])).toBeGreaterThanOrEqual(7);
  });
});
