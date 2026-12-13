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
