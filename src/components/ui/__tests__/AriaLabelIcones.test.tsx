import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Settings } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';

import { IconButton } from '../IconButton.js';
import { QuickThemeToggle, ThemeSwitcher } from '../ThemeSwitcher.js';

afterEach(cleanup);

describe('nome acessível — botões só-ícone ui', () => {
  it('QuickThemeToggle tem aria-label pt-BR (não só title)', () => {
    render(<QuickThemeToggle currentStyle="classic" onStyleChange={() => {}} />);
    expect(
      screen.getByRole('button', { name: 'Mudar estilo visual (atual: Clássico)' }),
    ).toBeInTheDocument();
  });

  it('ThemeSwitcher expõe aria-label e aria-pressed por estilo', () => {
    render(<ThemeSwitcher currentStyle="neon" onStyleChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Estilo Neon' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Estilo Clássico' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('IconButton exige e expõe aria-label, ícone decorativo oculto', () => {
    const { container } = render(
      <IconButton aria-label="Abrir configurações">
        <Settings />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Abrir configurações' })).toBeInTheDocument();
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});
