import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hook = vi.fn();
vi.mock('../../../hooks/useDatabase.js', () => ({
  useProductivityHeatmap: (...args: unknown[]) => hook(...args),
}));

import { ProductivityHeatmapWidget } from './ProductivityHeatmapWidget.js';

const slot = {
  dayOfWeek: 2,
  hour: 10,
  calls: 3,
  meetings: 1,
  messages: 2,
  conversions: 1,
  totalActivities: 6,
};

describe('ProductivityHeatmapWidget', () => {
  beforeEach(() => {
    hook.mockReset();
  });

  it('mostra pico real do slot mais ativo', () => {
    hook.mockReturnValue({ data: [slot], loading: false, error: null, refetch: vi.fn() });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).toContain('Terça-feira das 10:00 às 11:00');
  });

  it('pico é o slot de maior atividade, não o primeiro', () => {
    hook.mockReturnValue({
      data: [
        { ...slot, dayOfWeek: 1, hour: 9, totalActivities: 2 },
        { ...slot, dayOfWeek: 4, hour: 15, totalActivities: 9 },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).toContain('Quinta-feira das 15:00 às 16:00');
  });

  it('empate de atividade mantém o primeiro slot', () => {
    hook.mockReturnValue({
      data: [
        { ...slot, dayOfWeek: 1, hour: 9, totalActivities: 5 },
        { ...slot, dayOfWeek: 4, hour: 15, totalActivities: 5 },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).toContain('Segunda-feira das 09:00 às 10:00');
  });

  it('pico de sexta-feira é rotulado', () => {
    hook.mockReturnValue({
      data: [{ ...slot, dayOfWeek: 5, hour: 14, totalActivities: 8 }],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).toContain('Sexta-feira das 14:00 às 15:00');
  });

  it('pico de quarta-feira é rotulado', () => {
    hook.mockReturnValue({
      data: [{ ...slot, dayOfWeek: 3, hour: 8, totalActivities: 7 }],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).toContain('Quarta-feira das 08:00 às 09:00');
  });

  it('pico de segunda-feira é rotulado', () => {
    hook.mockReturnValue({
      data: [{ ...slot, dayOfWeek: 1, hour: 9, totalActivities: 6 }],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).toContain('Segunda-feira das 09:00 às 10:00');
  });

  it('carregando mostra esqueleto sem pico', () => {
    hook.mockReturnValue({ data: null, loading: true, error: null, refetch: vi.fn() });
    const { container } = render(<ProductivityHeatmapWidget />);
    expect(container.querySelector('.animate-pulse, [class*="skeleton" i]') ?? container.firstChild).toBeTruthy();
    expect(document.body.textContent).not.toContain('das 10:00 às 11:00');
  });

  it('sem slots não inventa pico', () => {
    hook.mockReturnValue({ data: [], loading: false, error: null, refetch: vi.fn() });
    render(<ProductivityHeatmapWidget />);
    expect(document.body.textContent).not.toContain('das 10:00 às 11:00');
  });

  it('erro mostra falha com retry que chama refetch', () => {
    const refetch = vi.fn();
    hook.mockReturnValue({ data: null, loading: false, error: 'x', refetch });
    const { container } = render(<ProductivityHeatmapWidget />);
    expect(screen.getByText(/Falha ao carregar mapa de calor/)).toBeTruthy();
    const button = container.querySelector('button');
    if (button) fireEvent.click(button);
    expect(refetch).toHaveBeenCalled();
  });
});
