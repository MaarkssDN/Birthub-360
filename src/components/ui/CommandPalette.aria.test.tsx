import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { OPEN_COMMAND_PALETTE_EVENT } from '../../lib/paletteIntent.js';
import { CommandPalette } from './CommandPalette.js';

vi.mock('../../contexts/AuthContext.js', () => ({
  useAuth: () => ({
    currentUser: { role: 'ADMIN' },
    isAdmin: true,
    canAccessCommercialIntelligence: true,
    canAccessCopilotoIa: true,
  }),
}));

vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(async () => ({ data: [] })) },
}));

vi.mock('../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));

function openPalette() {
  render(
    <MemoryRouter initialEntries={['/app/dashboard']}>
      <CommandPalette />
    </MemoryRouter>,
  );
  act(() => {
    window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT));
  });
  return screen.getByRole('combobox');
}

describe('CommandPalette — padrão combobox/listbox (gap id3732)', () => {
  it('expõe combobox, listbox e option selecionada via aria-activedescendant', () => {
    const input = openPalette();

    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', 'command-palette-listbox');
    expect(screen.getByRole('listbox')).toHaveAttribute('id', 'command-palette-listbox');

    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(options[1]).toHaveAttribute('aria-selected', 'false');
    expect(input).toHaveAttribute('aria-activedescendant', options[0].id);
    // Foco permanece no input: options fora da ordem de Tab.
    expect(options[0]).toHaveAttribute('tabindex', '-1');
  });

  it('ArrowDown move aria-activedescendant e aria-selected para o próximo item', () => {
    const input = openPalette();
    const options = screen.getAllByRole('option');

    fireEvent.keyDown(input, { key: 'ArrowDown' });

    expect(input).toHaveAttribute('aria-activedescendant', options[1].id);
    expect(options[0]).toHaveAttribute('aria-selected', 'false');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
  });

  it('container da busca tem indicador de foco focus-within (gap id3752)', () => {
    const input = openPalette();
    // Input usa outline-none + ring-0: o indicador substituto é o ring
    // focus-within do container, visível quando o input recebe foco.
    expect(input.className).toContain('focus-visible:ring-0');
    expect(input.parentElement?.className).toContain('focus-within:ring-2');
    expect(input.parentElement?.className).toContain('focus-within:ring-brand');
  });
});
