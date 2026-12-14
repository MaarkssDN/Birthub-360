import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  areRevenueChartPropsEqual,
  computeNormalizedRevenueDataset,
  RevenueChart,
} from './RevenueChart.js';

describe('computeNormalizedRevenueDataset', () => {
  it('vazio retorna zeros, sem inventar ponto', () => {
    expect(computeNormalizedRevenueDataset([])).toEqual({
      points: [],
      totalRevenue: 0,
      totalTarget: 0,
      maxRevenue: 0,
    });
  });

  it('normaliza pelo maior entre receita e meta e soma totais', () => {
    const summary = computeNormalizedRevenueDataset([
      { period: 'jan', revenue: 50, target: 100 },
      { period: 'fev', revenue: 200 },
    ]);
    expect(summary.totalRevenue).toBe(250);
    expect(summary.totalTarget).toBe(100);
    expect(summary.maxRevenue).toBe(200);
    expect(summary.points.map((p) => p.percentOfMax)).toEqual([25, 100]);
  });

  it('um ponto é 100% do máximo', () => {
    const summary = computeNormalizedRevenueDataset([{ period: 'jan', revenue: 80 }]);
    expect(summary.points[0].percentOfMax).toBe(100);
    expect(summary.totalRevenue).toBe(80);
  });

  it('meta maior que receita define o máximo', () => {
    const summary = computeNormalizedRevenueDataset([{ period: 'jan', revenue: 25, target: 100 }]);
    expect(summary.maxRevenue).toBe(100);
    expect(summary.points[0].percentOfMax).toBe(25);
  });

  it('clampa negativos e não-finitos para zero', () => {
    const summary = computeNormalizedRevenueDataset([
      { period: 'jan', revenue: -10, target: Number.NaN },
      { period: 'fev', revenue: Number.POSITIVE_INFINITY },
    ]);
    expect(summary.totalRevenue).toBe(0);
    expect(summary.points.every((p) => p.percentOfMax === 0)).toBe(true);
  });
});

describe('areRevenueChartPropsEqual', () => {
  it('mesmos valores em nova referência são iguais; valor mudado não', () => {
    const a = { data: [{ period: 'jan', revenue: 10, target: 20 }] };
    expect(
      areRevenueChartPropsEqual(a, { data: [{ period: 'jan', revenue: 10, target: 20 }] }),
    ).toBe(true);
    expect(
      areRevenueChartPropsEqual(a, { data: [{ period: 'jan', revenue: 11, target: 20 }] }),
    ).toBe(false);
    expect(areRevenueChartPropsEqual(a, { ...a, title: 'Outro' })).toBe(false);
  });
});

describe('RevenueChart', () => {
  it('renderiza total real e períodos; vazio mostra total zero sem barras', () => {
    const { rerender } = render(
      <RevenueChart data={[{ period: 'jan', revenue: 1500 }]} title="Receita" />,
    );
    expect(screen.getByTestId('revenue-chart-total').textContent).toContain('1.500');
    expect(screen.getByText('jan')).toBeTruthy();

    rerender(<RevenueChart data={[]} title="Receita" />);
    expect(screen.getByTestId('revenue-chart-total').textContent).toContain('0');
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('dois períodos renderizam duas barras', () => {
    render(
      <RevenueChart
        data={[
          { period: 'jan', revenue: 1000 },
          { period: 'fev', revenue: 2000 },
        ]}
        title="Receita"
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByTestId('revenue-chart-total').textContent).toContain('3.000');
  });
});
