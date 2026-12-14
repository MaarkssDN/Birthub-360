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

  it('funil vazio passa série vazia sem inventar etapa', () => {
    render(<FunnelChart data={[]} title="Vazio" />);
    const option = setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ type: string; data: unknown }>;
    };
    expect(option.series[0].data).toEqual([]);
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

  it('sankey vazio passa nós e links vazios', () => {
    render(<SankeyChart nodes={[]} links={[]} />);
    const option = setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ data: unknown; links: unknown }>;
    };
    expect(option.series[0].data).toEqual([]);
    expect(option.series[0].links).toEqual([]);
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

  it('barras vazias passam categorias e séries vazias', () => {
    render(<BarChart data={{ categories: [], series: [] }} />);
    const option = setOption.mock.calls.at(-1)?.[0] as {
      xAxis: { data: string[] };
      series: unknown[];
    };
    expect(option.xAxis.data).toEqual([]);
    expect(option.series).toEqual([]);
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

import { HeatmapChart, LineChart } from './index.js';

describe('HeatmapChart e LineChart (ECharts)', () => {
  beforeEach(() => {
    setOption.mockReset();
  });

  it('heatmap passa células, visualMap e tooltip formatado', () => {
    const data: [number, number, number][] = [[10, 2, 9]];
    render(<HeatmapChart data={data} maxValue={20} />);
    expect(screen.getByLabelText('Heatmap de atividades')).toBeTruthy();
    const option = setOption.mock.calls.at(-1)?.[0] as {
      visualMap: { max: number };
      series: Array<{ type: string; data: unknown }>;
      tooltip: { formatter: (p: { data: number[] }) => string };
    };
    expect(option.series[0]).toMatchObject({ type: 'heatmap', data });
    expect(option.visualMap.max).toBe(20);
    expect(option.tooltip.formatter({ data: [10, 2, 9] })).toBe('Ter 10h: 9 atividades');
  });

  it('linha mapeia séries com smooth padrão', () => {
    render(
      <LineChart data={{ categories: ['jan'], series: [{ name: 'Receita', data: [42] }] }} />,
    );
    expect(screen.getByLabelText('Gráfico de linha')).toBeTruthy();
    const option = setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ name: string; type: string; data: number[]; smooth: boolean }>;
    };
    expect(option.series[0]).toMatchObject({
      name: 'Receita',
      type: 'line',
      data: [42],
      smooth: true,
    });
  });

  it('linha respeita smooth falso explícito', () => {
    render(
      <LineChart
        data={{ categories: ['jan'], series: [{ name: 'S', data: [1], smooth: false }] }}
      />,
    );
    const option = setOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ smooth: boolean }>;
    };
    expect(option.series[0].smooth).toBe(false);
  });
});
