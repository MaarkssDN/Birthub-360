import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Card, CardDescription } from '../Card.js';
import { Pagination } from '../Pagination.js';

afterEach(() => {
  cleanup();
});

describe('Pagination — foco visível (design system)', () => {
  it('botões de navegação têm anel focus-visible com token', () => {
    render(<Pagination page={2} totalPages={5} onPageChange={vi.fn()} />);
    for (const name of ['Primeira página', 'Anterior', 'Próxima', 'Última página']) {
      const btn = screen.getByRole('button', { name });
      expect(btn.className).toContain('focus-visible:ring-2');
      expect(btn.className).toContain('focus-visible:ring-focus-ring');
    }
  });
});

describe('Card — tokens em vez de cor hardcoded', () => {
  it('CardDescription usa text-ink-2 e Card usa bg-surface', () => {
    const { container } = render(
      <Card>
        <CardDescription>Descrição</CardDescription>
      </Card>,
    );
    expect(screen.getByText('Descrição').className).toContain('text-ink-2');
    expect(container.firstChild).toHaveClass('bg-surface/95');
    expect(container.innerHTML).not.toContain('#16171B');
    expect(container.innerHTML).not.toContain('#3B5A75');
  });

  it('variantes com sombra ciano usam token --brand, sem rgba hardcoded', () => {
    const { container } = render(<Card variant="neon">Neon</Card>);
    expect(container.innerHTML).toContain('color-mix(in_srgb,var(--brand)_18%,transparent)');
    expect(container.innerHTML).not.toContain('rgba(0,212,255');
  });
});
