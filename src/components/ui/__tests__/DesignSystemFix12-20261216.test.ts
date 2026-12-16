import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ButtonGroup } from '../ButtonGroup.js';
import { EmptyState } from '../EmptyState.js';

afterEach(() => {
  cleanup();
});

describe('ButtonGroup — instâncias independentes (FIX-DESIGN-10 lote 51)', () => {
  it('dois grupos coexistem, seleção é aria-pressed e clique dispara onChange', () => {
    const onChange = vi.fn();
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(ButtonGroup, {
          key: 'a',
          label: 'Período',
          value: 'dia',
          onChange,
          items: [
            { value: 'dia', label: 'Dia' },
            { value: 'semana', label: 'Semana' },
          ],
        }),
        React.createElement(ButtonGroup, {
          key: 'b',
          label: 'Visão',
          value: 'lista',
          onChange: vi.fn(),
          items: [
            { value: 'lista', label: 'Lista' },
            { value: 'grade', label: 'Grade' },
          ],
        }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Dia' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    expect(onChange).toHaveBeenCalledWith('semana');
  });
});

describe('EmptyState — anúncio e outline', () => {
  it('é status com título no nível pedido', () => {
    render(
      React.createElement(EmptyState, {
        title: 'Nada por aqui',
        description: 'Nenhum registro no período.',
        headingLevel: 2,
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Nada por aqui');
    expect(screen.getByRole('heading', { level: 2, name: 'Nada por aqui' })).toBeInTheDocument();
  });
});
