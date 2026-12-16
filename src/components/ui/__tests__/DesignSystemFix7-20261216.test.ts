import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
// Embla exige APIs de layout ausentes no jsdom; mock mínimo da superfície usada.
vi.mock('embla-carousel-react', () => {
  // API estável entre renders, como a real — objeto novo a cada render
  // re-dispararia o useEffect do Carousel em loop.
  const api = {
    selectedScrollSnap: () => 0,
    canScrollPrev: () => false,
    canScrollNext: () => true,
    scrollSnapList: () => [0, 1],
    on: () => {},
    off: () => {},
    scrollPrev: () => {},
    scrollNext: () => {},
    scrollTo: () => {},
  };
  const ref = () => {};
  return { default: () => [ref, api] };
});
vi.mock('embla-carousel-autoplay', () => ({ default: () => ({}) }));

import { Carousel, CarouselSlide } from '../Carousel.js';
import { ContextualTip } from '../ContextualTip.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ContextualTip — tokens e região controlada (FIX-DESIGN-SYSTEM-7)', () => {
  it('expandir/recolher controla a descrição por aria-controls, sem paleta crua', () => {
    const { container } = render(
      React.createElement(ContextualTip, {
        id: 'tip-1',
        title: 'Dica',
        description: 'Use o filtro por etapa.',
        actionLabel: 'Aplicar',
        onAction: () => {},
      }),
    );
    const toggle = screen.getByRole('button', { name: 'Recolher dica' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const bodyId = toggle.getAttribute('aria-controls');
    expect(bodyId).toBeTruthy();
    expect(document.getElementById(bodyId as string)).toHaveTextContent('Use o filtro por etapa.');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Expandir dica' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByText('Use o filtro por etapa.')).toBeNull();
    expect(container.innerHTML).not.toMatch(/(amber|orange|blue|gray|red)-\d/);
    expect(screen.queryByRole('heading', { name: 'Dica' })).toBeNull();
  });
});

describe('Carousel — anúncio e dots (FIX-DESIGN-SYSTEM-7)', () => {
  it('região nomeada, setas nomeadas e status de slide presente', () => {
    render(
      React.createElement(
        Carousel,
        { autoPlay: 0 },
        React.createElement(CarouselSlide, { key: 'a' }, 'Slide A'),
        React.createElement(CarouselSlide, { key: 'b' }, 'Slide B'),
      ),
    );
    expect(screen.getByRole('region', { name: 'Carrossel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Slide anterior' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próximo slide' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Slide 1 de 2');
    const dots = screen.getAllByRole('tab');
    expect(dots).toHaveLength(2);
    expect(dots[0]).toHaveAttribute('tabindex', '0');
    expect(dots[1]).toHaveAttribute('tabindex', '-1');
    expect(dots[0]).toHaveAccessibleName('Ir para slide 1 de 2');
  });
});
