import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TeamRankingWidget } from './TeamRankingWidget.js';

describe('TeamRankingWidget', () => {
  it('ordena por ganhos e ignora linha sem nome', () => {
    render(
      <TeamRankingWidget
        byOwner={[
          { label: 'Bruno', count: 10, won: 2 },
          { label: '', count: 99, won: 99 },
          { label: 'Ana', count: 8, won: 5 },
        ]}
        loading={false}
        onRetry={vi.fn()}
      />,
    );
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Ana')).toBeLessThan(text.indexOf('Bruno'));
  });

  it('empate de ganhos mantém ordem recebida', () => {
    render(
      <TeamRankingWidget
        byOwner={[
          { label: 'Bruno', count: 10, won: 3 },
          { label: 'Ana', count: 8, won: 3 },
        ]}
        loading={false}
        onRetry={vi.fn()}
      />,
    );
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Bruno')).toBeLessThan(text.indexOf('Ana'));
  });

  it('erro mostra alerta e retry chama onRetry', () => {
    const onRetry = vi.fn();
    render(<TeamRankingWidget byOwner={[]} loading={false} error="falhou" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('carregando não mostra ranking nem vazio', () => {
    const { container } = render(<TeamRankingWidget byOwner={[]} loading onRetry={vi.fn()} />);
    expect(screen.queryByText(/Ainda não há dados suficientes/)).toBeNull();
    expect(container.querySelectorAll('.aurora-skeleton')).toHaveLength(3);
  });

  it('único vendedor aparece no ranking', () => {
    render(
      <TeamRankingWidget
        byOwner={[{ label: 'Carla', count: 4, won: 1 }]}
        loading={false}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByText('Carla')).toBeTruthy();
  });

  it('vazio sem erro mostra estado honesto, sem ranking inventado', () => {
    render(<TeamRankingWidget byOwner={[]} loading={false} onRetry={vi.fn()} />);
    expect(screen.getByText(/Ainda não há dados suficientes/)).toBeTruthy();
  });
});
