import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KpiTile } from '../KpiTile.js';

afterEach(() => {
  cleanup();
});

describe('KpiTile — "Abrir detalhe" visível também no foco (Mia 35, gap id3739)', () => {
  it('revela no group-focus-within, não só no group-hover', () => {
    render(<KpiTile label="Receita" value="R$ 10" onClick={vi.fn()} />);
    const hint = screen.getByText('Abrir detalhe');
    expect(hint.className).toContain('group-hover:opacity-100');
    expect(hint.className).toContain('group-focus-within:opacity-100');
  });

  it('dica visual é aria-hidden e o nome acessível do botão já diz "Abrir detalhe"', () => {
    render(<KpiTile label="Receita" value="R$ 10" onClick={vi.fn()} />);
    expect(screen.getByText('Abrir detalhe')).toHaveAttribute('aria-hidden', 'true');
    expect(
      screen.getByRole('button', { name: 'Receita: R$ 10. Abrir detalhe' }),
    ).toBeInTheDocument();
  });

  it('sem onClick não renderiza botão nem dica', () => {
    render(<KpiTile label="Receita" value="R$ 10" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('Abrir detalhe')).not.toBeInTheDocument();
  });
});
