import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BentoCard } from '../bento/BentoCard.js';
import { HolographicCard } from '../HolographicCard.js';

afterEach(() => cleanup());

describe('div clicável acessível por teclado (Noa 31)', () => {
  it('BentoCard tilt com onClick é focável e ativa com Enter/Espaço', () => {
    const onClick = vi.fn();
    render(
      <BentoCard tilt onClick={onClick}>
        Abrir módulo
      </BentoCard>,
    );
    const card = screen.getByRole('button', { name: /Abrir módulo/ });
    expect(card).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('HolographicCard com onClick é focável e ativa com Enter; sem onClick não vira botão', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <HolographicCard onClick={onClick}>Detalhes</HolographicCard>,
    );
    const card = screen.getByRole('button', { name: /Detalhes/ });
    expect(card).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<HolographicCard>Detalhes</HolographicCard>);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
