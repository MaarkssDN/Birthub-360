import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { CommandPalette } from '../CommandPalette.js';

vi.mock('../../../lib/api.js', () => ({
  api: { get: vi.fn().mockResolvedValue({ data: [] }) },
}));

vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn(), isEnabled: vi.fn(() => true) },
}));

// WCAG 2.1.4: atalho de tecla de caractere única precisa poder desligar/
// remapear ou só valer com foco. Em ui/ não há atalho assim: o único global
// é Ctrl/Cmd+K (modificado); resto é Escape/setas/Home/End ou Enter/Espaço
// no elemento focado. Teste-guarda: 'k' sozinho não abre a paleta.
describe('AtalhosTecla (WCAG 2.1.4)', () => {
  it('tecla "k" sem modificador não abre a CommandPalette; Ctrl+K abre', () => {
    render(
      <MemoryRouter>
        <CommandPalette />
      </MemoryRouter>,
    );
    fireEvent.keyDown(window, { key: 'k' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(window, { key: 'K', shiftKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
