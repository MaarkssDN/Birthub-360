import { cleanup, render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VisualState } from '../VisualState.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubMatchMedia(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    })),
  );
}

describe('VisualState PROCESSING — prefers-reduced-motion', () => {
  it('com reduce, PulseLoader fica estático em opacity 1 (sem loop)', () => {
    stubMatchMedia(true);
    const { container } = render(<VisualState state="PROCESSING" label="Processando" />);
    // Estado final estático: framer não escreve opacity < 1 nem loop.
    const spans = Array.from(container.querySelectorAll('span'));
    for (const span of spans) {
      expect(['', '1']).toContain((span as HTMLElement).style.opacity);
    }
    expect(container.textContent).toContain('Processando');
  });

  it('sem reduce, renderiza normalmente', () => {
    stubMatchMedia(false);
    const { getByText } = render(<VisualState state="PROCESSING" label="Processando" />);
    expect(getByText('Processando')).toBeInTheDocument();
  });
});
