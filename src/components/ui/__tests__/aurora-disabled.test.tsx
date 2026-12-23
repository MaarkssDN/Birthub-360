import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AuroraButton } from '../AuroraButton.js';
import { Button } from '../Button.js';

afterEach(() => {
  cleanup();
});

describe('AuroraButton disabled (id3783)', () => {
  it('disabled: opacity/cursor, glow desligado e sem hover no núcleo', () => {
    const { container } = render(
      React.createElement(AuroraButton, { disabled: true }, 'Enviar'),
    );
    const button = screen.getByRole('button', { name: 'Enviar' });
    expect(button).toBeDisabled();
    expect(button.className).toContain('disabled:opacity-50');
    expect(button.className).toContain('disabled:cursor-not-allowed');
    // glow: nenhum span conic renderizado
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(0);
    expect(button.innerHTML).not.toContain('group-hover:');
  });

  it('habilitado: glow presente e hover ativo', () => {
    const { container } = render(React.createElement(AuroraButton, null, 'Enviar'));
    const button = screen.getByRole('button', { name: 'Enviar' });
    expect(button).not.toBeDisabled();
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(2);
    expect(button.innerHTML).toContain('group-hover:');
  });
});

describe('Button disabled cursor (id3783)', () => {
  it('disabled tem cursor-not-allowed sem pointer-events-none', () => {
    render(React.createElement(Button, { disabled: true }, 'Salvar'));
    const button = screen.getByRole('button', { name: 'Salvar' });
    expect(button).toBeDisabled();
    expect(button.className).toContain('disabled:cursor-not-allowed');
    expect(button.className).not.toContain('disabled:pointer-events-none');
  });
});
