import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Embla exige APIs de layout ausentes no jsdom; mock controlável da
// superfície usada pelo Carousel, com disparo manual do evento 'select'.
const embla = vi.hoisted(() => {
  const state = { selected: 0, handlers: {} as Record<string, () => void> };
  const api = {
    selectedScrollSnap: () => state.selected,
    canScrollPrev: () => state.selected > 0,
    canScrollNext: () => state.selected < 2,
    scrollSnapList: () => [0, 1, 2],
    on: (event: string, cb: () => void) => {
      state.handlers[event] = cb;
    },
    off: () => {},
    scrollPrev: vi.fn(),
    scrollNext: vi.fn(),
    scrollTo: vi.fn(),
  };
  return { state, api };
});
vi.mock('embla-carousel-react', () => {
  const ref = () => {};
  return { default: () => [ref, embla.api] };
});
vi.mock('embla-carousel-autoplay', () => ({ default: () => ({}) }));

import { Carousel, CarouselSlide } from '../Carousel.js';

function renderCarousel() {
  return render(
    React.createElement(
      Carousel,
      { autoPlay: 0 },
      React.createElement(CarouselSlide, { key: 'a' }, 'Slide A'),
      React.createElement(CarouselSlide, { key: 'b' }, 'Slide B'),
      React.createElement(CarouselSlide, { key: 'c' }, 'Slide C'),
    ),
  );
}

function advanceTo(index: number) {
  act(() => {
    embla.state.selected = index;
    embla.state.handlers.select?.();
  });
}

beforeEach(() => {
  embla.state.selected = 0;
  embla.state.handlers = {};
  embla.api.scrollTo.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Carousel — dots B2-07 (alvo 44px, aria-current, salto só visitado)', () => {
  it('dot atual tem aria-current e alvo mínimo de 44px; futuro não visitado é desabilitado', () => {
    renderCarousel();
    const dots = screen.getAllByRole('tab');
    expect(dots).toHaveLength(3);
    expect(dots[0]).toHaveAttribute('aria-current', 'true');
    expect(dots[0]).toHaveAttribute('aria-selected', 'true');
    expect(dots[0].className).toContain('h-11');
    expect(dots[0].className).toContain('min-w-11');
    expect(dots[1]).toBeDisabled();
    expect(dots[2]).toBeDisabled();
    expect(dots[2]).toHaveAccessibleName('Slide 3 de 3 (ainda não visitado)');
    fireEvent.click(dots[2]);
    expect(embla.api.scrollTo).not.toHaveBeenCalled();
  });

  it('após visitar sequencialmente, dot visitado libera o salto e o futuro segue bloqueado', () => {
    renderCarousel();
    advanceTo(1);
    const dots = screen.getAllByRole('tab');
    expect(dots[1]).toHaveAttribute('aria-current', 'true');
    expect(dots[0]).not.toHaveAttribute('aria-current');
    expect(dots[0]).toBeEnabled();
    expect(dots[2]).toBeDisabled();
    fireEvent.click(dots[0]);
    expect(embla.api.scrollTo).toHaveBeenCalledWith(0);
    fireEvent.click(dots[2]);
    expect(embla.api.scrollTo).not.toHaveBeenCalledWith(2);
  });

  it('teclado: End/ArrowRight param no maior visitado, sem saltar para o fim', () => {
    renderCarousel();
    advanceTo(1);
    const dots = screen.getAllByRole('tab');
    fireEvent.keyDown(dots[1], { key: 'End' });
    expect(embla.api.scrollTo).toHaveBeenCalledWith(1);
    expect(embla.api.scrollTo).not.toHaveBeenCalledWith(2);
    embla.api.scrollTo.mockClear();
    fireEvent.keyDown(dots[1], { key: 'ArrowRight' });
    expect(embla.api.scrollTo).toHaveBeenCalledWith(1);
    expect(embla.api.scrollTo).not.toHaveBeenCalledWith(2);
  });
});
