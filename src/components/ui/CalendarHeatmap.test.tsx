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

  it('sem onSelectDay as células ficam desabilitadas', () => {
    render(<CalendarHeatmap days={[{ date: '2026-12-10', count: 2 }]} />);
    const cell = screen.getByLabelText('2026-12-10: 2 atividades') as HTMLButtonElement;
    expect(cell.disabled).toBe(true);
  });

  it('desabilitada comunica motivo padrão via title e aria-describedby sr-only', () => {
    const { container } = render(<CalendarHeatmap days={[{ date: '2026-12-10', count: 2 }]} />);
    const cell = screen.getByLabelText('2026-12-10: 2 atividades');
    expect(cell.getAttribute('title')).toBe('Somente leitura — seleção de dia indisponível');
    const describedBy = cell.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const description = container.querySelector(`#${describedBy}`);
    expect(description?.textContent).toBe('Somente leitura — seleção de dia indisponível');
    expect(description?.className).toContain('sr-only');
  });

  it('disabledReason do consumidor substitui o motivo padrão', () => {
    render(
      <CalendarHeatmap
        days={[{ date: '2026-12-10', count: 2 }]}
        disabledReason="Período encerrado para edição"
      />,
    );
    const cell = screen.getByLabelText('2026-12-10: 2 atividades');
    expect(cell.getAttribute('title')).toBe('Período encerrado para edição');
    expect(screen.getByText('Período encerrado para edição')).toBeTruthy();
  });

  it('clicável não expõe motivo nem descrição', () => {
    render(
      <CalendarHeatmap
        days={[{ date: '2026-12-10', count: 2 }]}
        onSelectDay={vi.fn()}
        disabledReason="Período encerrado para edição"
      />,
    );
    const cell = screen.getByLabelText('2026-12-10: 2 atividades') as HTMLButtonElement;
    expect(cell.disabled).toBe(false);
    expect(cell.getAttribute('title')).toBeNull();
    expect(cell.getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText('Período encerrado para edição')).toBeNull();
  });
});
