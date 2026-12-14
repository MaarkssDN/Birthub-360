import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { confettiMock, autoplayMock, emblaMock, motionState } = vi.hoisted(() => ({
  confettiMock: vi.fn(),
  autoplayMock: vi.fn((options: unknown) => ({ name: 'autoplay', options })),
  emblaMock: vi.fn((_options: unknown, _plugins: unknown) => [vi.fn(), undefined]),
  // framer-motion cacheia a preferência globalmente; controlar o hook direto.
  motionState: { reduce: false },
}));

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => motionState.reduce };
});

vi.mock('canvas-confetti', () => ({ default: confettiMock }));
vi.mock('embla-carousel-autoplay', () => ({ default: autoplayMock }));
vi.mock('embla-carousel-react', () => ({ default: emblaMock }));
vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ info: { label: 'Sintético', description: 'Sintético' } }),
}));
vi.mock('../../../lib/api.js', () => ({
  api: {
    post: vi.fn(async () => ({
      result: { subject: 'Assunto sintético', body: 'Corpo sintético', icpAnalysis: 'Sintético' },
    })),
  },
}));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { AIEmailGenerator } from '../AIEmailGenerator.js';
import { Carousel, CarouselSlide } from '../Carousel.js';

function renderCarousel() {
  render(
    <Carousel autoPlay={5000}>
      <CarouselSlide>Slide sintético</CarouselSlide>
    </Carousel>,
  );
}

afterEach(() => {
  cleanup();
  motionState.reduce = false;
  vi.clearAllMocks();
});

describe('reduced-motion restante — autoplay e confetti', () => {
  it('Carousel com autoplay pausa em hover/foco sem reduced-motion', () => {
    renderCarousel();
    expect(autoplayMock).toHaveBeenCalledWith(
      expect.objectContaining({ stopOnMouseEnter: true, stopOnFocusIn: true }),
    );
    expect(emblaMock.mock.calls[0][1]).toHaveLength(1);
  });

  it('Carousel não registra autoplay quando reduce', async () => {
    motionState.reduce = true;
    renderCarousel();
    expect(autoplayMock).not.toHaveBeenCalled();
    expect(emblaMock.mock.calls[0][1]).toHaveLength(0);
  });

  it('confetti do AIEmailGenerator respeita reduced-motion', async () => {
    render(<AIEmailGenerator companyName="Empresa Sintética" />);
    fireEvent.click(screen.getByRole('button', { name: /Sintetizar E-mail com IA/ }));
    await waitFor(() => expect(confettiMock).toHaveBeenCalled());
    expect(confettiMock).toHaveBeenCalledWith(
      expect.objectContaining({ disableForReducedMotion: true }),
    );
  });
});
