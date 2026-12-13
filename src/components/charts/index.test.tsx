import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const setOption = vi.fn();
const dispose = vi.fn();
vi.mock('echarts/core', () => ({
  use: vi.fn(),
  init: vi.fn(() => ({ setOption, dispose, resize: vi.fn() })),
}));
vi.mock('echarts/charts', () => ({
  BarChart: {},
  FunnelChart: {},
  HeatmapChart: {},
  LineChart: {},
  SankeyChart: {},
}));
vi.mock('echarts/components', () => ({
  CalendarComponent: {},
  GridComponent: {},
  LegendComponent: {},
  TitleComponent: {},
  TooltipComponent: {},
  VisualMapComponent: {},
}));
vi.mock('echarts/renderers', () => ({ CanvasRenderer: {} }));
vi.mock('../../contexts/ThemeContext.js', () => ({ useTheme: () => ({ theme: 'dark' }) }));

import { FunnelChart } from './index.js';

describe('FunnelChart (ECharts)', () => {
  beforeEach(() => {
    setOption.mockReset();
    dispose.mockReset();
  });

  it('passa os dados reais para a série funnel', () => {
    const data = [
      { name: 'Leads', value: 100 },
      { name: 'Ganhos', value: 10 },
    ];
    render(<FunnelChart data={data} title="Pipeline" />);
    expect(screen.getByLabelText('Pipeline')).toBeTruthy();
    const option = setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ type: string; data: unknown }>;
    };
    expect(option.series[0].type).toBe('funnel');
    expect(option.series[0].data).toEqual(data);
  });

  it('sem título usa rótulo acessível padrão', () => {
    render(<FunnelChart data={[]} />);
    expect(screen.getByLabelText('Gráfico funil')).toBeTruthy();
  });

  it('desmontar destrói a instância', () => {
    const { unmount } = render(<FunnelChart data={[{ name: 'A', value: 1 }]} />);
    unmount();
    expect(dispose).toHaveBeenCalled();
  });
});

import { BarChart, SankeyChart } from './index.js';

describe('SankeyChart e BarChart (ECharts)', () => {
  beforeEach(() => {
    setOption.mockReset();
  });

  it('sankey passa nós e links reais', () => {
    const nodes = [{ name: 'Lead' }, { name: 'Ganho' }];
    const links = [{ source: 'Lead', target: 'Ganho', value: 7 }];
    render(<SankeyChart nodes={nodes} links={links} />);
    expect(screen.getByLabelText('Gráfico sankey')).toBeTruthy();
    const option = setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ type: string; data: unknown; links: unknown }>;
    };
    expect(option.series[0].type).toBe('sankey');
    expect(option.series[0].data).toEqual(nodes);
    expect(option.series[0].links).toEqual(links);
  });

  it('barras mapeiam séries e categorias', () => {
    render(
      <BarChart
        data={{ categories: ['jan', 'fev'], series: [{ name: 'Ganhos', data: [3, 5] }] }}
      />,
    );
    expect(screen.getByLabelText('Gráfico de barras')).toBeTruthy();
    const option = setOption.mock.calls.at(-1)?.[0] as {
      xAxis: { data: string[] };
      series: Array<{ name: string; type: string; data: number[] }>;
    };
    expect(option.xAxis.data).toEqual(['jan', 'fev']);
    expect(option.series[0]).toMatchObject({ name: 'Ganhos', type: 'bar', data: [3, 5] });
  });

  it('barras horizontais trocam os eixos', () => {
    render(
      <BarChart
        horizontal
        data={{ categories: ['A'], series: [{ name: 'S', data: [1] }] }}
      />,
    );
    const option = setOption.mock.calls.at(-1)?.[0] as {
      yAxis: { type: string; data: string[] };
      xAxis: { type: string };
    };
    expect(option.yAxis).toMatchObject({ type: 'category', data: ['A'] });
    expect(option.xAxis.type).toBe('value');
  });
});
