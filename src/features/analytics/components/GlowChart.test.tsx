import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GlowChart } from './GlowChart.js';

const data = [
  { month: '2026-11', created: 10, won: 4, lost: 2 },
  { month: '2026-12', created: 5, won: 1, lost: 3 },
];

describe('GlowChart', () => {
  it('mostra totais reais somados da série mensal', () => {
    render(<GlowChart data={data} />);
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getAllByText('5')).toHaveLength(2); // ganhos e perdidos somam 5
    expect(document.body.textContent).toContain('últimos 2 meses');
  });

  it('um mês usa singular no subtítulo', () => {
    render(<GlowChart data={[data[0]]} />);
    expect(document.body.textContent).toContain('do último mês');
    expect(document.body.textContent).not.toContain('últimos 1 meses');
  });

  it('três meses usa plural no subtítulo', () => {
    render(<GlowChart data={[...data, { month: '2027-01', created: 1, won: 0, lost: 0 }]} />);
    expect(document.body.textContent).toContain('últimos 3 meses');
  });

  it('quatro meses usa plural no subtítulo', () => {
    render(<GlowChart data={[...data, { month: '2027-01', created: 1, won: 0, lost: 0 }, { month: '2027-02', created: 2, won: 1, lost: 0 }]} />);
    expect(document.body.textContent).toContain('últimos 4 meses');
  });

  it('alternar série muda aria-pressed do botão', () => {
    render(<GlowChart data={data} />);
    const button = screen.getByText('Criados').closest('button');
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    if (button) fireEvent.click(button);
    expect(button?.getAttribute('aria-pressed')).toBe('false');
  });

  it('alternar ganhos não afeta o botão de criados', () => {
    render(<GlowChart data={data} />);
    const ganhos = screen.getByText('Ganhos').closest('button');
    const criados = screen.getByText('Criados').closest('button');
    if (ganhos) fireEvent.click(ganhos);
    expect(ganhos?.getAttribute('aria-pressed')).toBe('false');
    expect(criados?.getAttribute('aria-pressed')).toBe('true');
  });

  it('alternar perdidos não afeta ganhos', () => {
    render(<GlowChart data={data} />);
    const perdidos = screen.getByText('Perdidos').closest('button');
    const ganhos = screen.getByText('Ganhos').closest('button');
    if (perdidos) fireEvent.click(perdidos);
    expect(perdidos?.getAttribute('aria-pressed')).toBe('false');
    expect(ganhos?.getAttribute('aria-pressed')).toBe('true');
  });

  it('série vazia declara sem dados, sem totais inventados', () => {
    render(<GlowChart data={[]} />);
    expect(screen.getByText('Sem dados suficientes ainda.')).toBeTruthy();
  });

  it('erro mostra a mensagem em vez de série vazia', () => {
    render(<GlowChart data={[]} error="Falha ao buscar analytics" />);
    expect(screen.getByText('Falha ao buscar analytics')).toBeTruthy();
  });
});
