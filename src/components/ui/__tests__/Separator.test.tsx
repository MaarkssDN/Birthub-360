import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { Separator } from '../Separator.js';

afterEach(() => {
  cleanup();
});

describe('Separator', () => {
  it('padrão decorativo: aria-hidden, sem role separator, linha horizontal', () => {
    const { container } = render(<Separator data-testid="sep" />);
    const sep = screen.getByTestId('sep');
    expect(sep).toHaveAttribute('aria-hidden', 'true');
    expect(sep).not.toHaveAttribute('role');
    expect(sep).toHaveAttribute('data-orientation', 'horizontal');
    expect(sep.className).toContain('h-px');
    expect(sep.className).toContain('w-full');
    expect(container.querySelector('[role="separator"]')).toBeNull();
  });

  it('temático horizontal expõe role separator com aria-orientation', () => {
    render(<Separator decorative={false} aria-label="Fim da seção" />);
    const sep = screen.getByRole('separator', { name: 'Fim da seção' });
    expect(sep).toHaveAttribute('aria-orientation', 'horizontal');
    expect(sep).not.toHaveAttribute('aria-hidden');
  });

  it('vertical temático expõe aria-orientation vertical e linha vertical', () => {
    render(<Separator decorative={false} orientation="vertical" />);
    const sep = screen.getByRole('separator');
    expect(sep).toHaveAttribute('aria-orientation', 'vertical');
    expect(sep.className).toContain('w-px');
    expect(sep.className).toContain('self-stretch');
  });

  it('chamador não sobrescreve a semântica via props', () => {
    const { rerender } = render(
      // @ts-expect-error role conflitante de propósito
      <Separator data-testid="sep" role="separator" aria-hidden={false} />,
    );
    expect(screen.getByTestId('sep')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('sep')).not.toHaveAttribute('role');

    rerender(
      // @ts-expect-error role conflitante de propósito
      <Separator data-testid="sep" decorative={false} role="presentation" aria-hidden />,
    );
    expect(screen.getByTestId('sep')).toHaveAttribute('role', 'separator');
    expect(screen.getByTestId('sep')).not.toHaveAttribute('aria-hidden');
  });
});
