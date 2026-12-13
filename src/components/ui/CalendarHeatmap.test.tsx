import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarHeatmap } from './CalendarHeatmap.js';

describe('CalendarHeatmap', () => {
  it('sem dias não renderiza nada', () => {
    const { container } = render(<CalendarHeatmap days={[]} />);
    expect(container.textContent).toBe('');
  });

  it('preenche lacunas com zero e rotula contagem no singular/plural', () => {
    render(
      <CalendarHeatmap
        days={[
          { date: '2026-12-10', count: 1 },
          { date: '2026-12-12', count: 3 },
        ]}
      />,
    );
    expect(screen.getByLabelText('2026-12-10: 1 atividade')).toBeTruthy();
    expect(screen.getByLabelText('2026-12-11: 0 atividades')).toBeTruthy();
    expect(screen.getByLabelText('2026-12-12: 3 atividades')).toBeTruthy();
  });

  it('clique seleciona o dia e marca aria-pressed no selecionado', () => {
    const onSelectDay = vi.fn();
    render(
      <CalendarHeatmap
        days={[{ date: '2026-12-10', count: 2 }]}
        onSelectDay={onSelectDay}
        selectedDate="2026-12-10"
      />,
    );
    const cell = screen.getByLabelText('2026-12-10: 2 atividades');
    expect(cell.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(cell);
    expect(onSelectDay).toHaveBeenCalledWith('2026-12-10');
  });

  it('dia não selecionado não marca aria-pressed', () => {
    render(
      <CalendarHeatmap
        days={[{ date: '2026-12-10', count: 2 }]}
        onSelectDay={vi.fn()}
        selectedDate="2026-12-11"
      />,
    );
    expect(screen.getByLabelText('2026-12-10: 2 atividades').getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('um único dia renderiza uma célula', () => {
    render(<CalendarHeatmap days={[{ date: '2026-12-10', count: 7 }]} />);
    expect(screen.getByLabelText('2026-12-10: 7 atividades')).toBeTruthy();
    expect(screen.queryByLabelText('2026-12-11: 0 atividades')).toBeNull();
  });

  it('dois dias consecutivos renderizam duas células', () => {
    render(
      <CalendarHeatmap
        days={[
          { date: '2026-12-10', count: 1 },
          { date: '2026-12-11', count: 2 },
        ]}
      />,
    );
    expect(screen.getByLabelText('2026-12-10: 1 atividade')).toBeTruthy();
    expect(screen.getByLabelText('2026-12-11: 2 atividades')).toBeTruthy();
  });

  it('três dias consecutivos renderizam três células', () => {
    render(
      <CalendarHeatmap
        days={[
          { date: '2026-12-10', count: 1 },
          { date: '2026-12-11', count: 2 },
          { date: '2026-12-12', count: 3 },
        ]}
      />,
    );
    expect(screen.getByLabelText('2026-12-12: 3 atividades')).toBeTruthy();
  });

  it('sem onSelectDay as células ficam desabilitadas', () => {
    render(<CalendarHeatmap days={[{ date: '2026-12-10', count: 2 }]} />);
    const cell = screen.getByLabelText('2026-12-10: 2 atividades') as HTMLButtonElement;
    expect(cell.disabled).toBe(true);
  });
});
