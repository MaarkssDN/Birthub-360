import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarHeatmap } from '../CalendarHeatmap.js';
import { StatsGrid } from '../StatsGrid.js';

afterEach(() => {
  cleanup();
});

describe('StatsGrid — tokens e lista (FIX-DESIGN-SYSTEM-9)', () => {
  it('métricas são listitem sem hex literal no DOM', () => {
    const { container } = render(React.createElement(StatsGrid));
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{6}/);
    expect(container.innerHTML).toContain('color-mix');
  });
});

describe('CalendarHeatmap — leitura × seleção', () => {
  const days = [
    { date: '2026-12-14', count: 3 },
    { date: '2026-12-15', count: 1 },
  ];

  it('sem onSelectDay, células são img rotulada e não botão desabilitado', () => {
    render(React.createElement(CalendarHeatmap, { days }));
    expect(screen.getByRole('img', { name: '2026-12-14: 3 atividades' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('com onSelectDay, células são botão pressionável que dispara a data', () => {
    const onSelectDay = vi.fn();
    render(
      React.createElement(CalendarHeatmap, {
        days,
        onSelectDay,
        selectedDate: '2026-12-15',
      }),
    );
    const selected = screen.getByRole('button', { name: '2026-12-15: 1 atividade' });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '2026-12-14: 3 atividades' }));
    expect(onSelectDay).toHaveBeenCalledWith('2026-12-14');
  });
});
