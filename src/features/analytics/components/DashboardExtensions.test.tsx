import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Captura as props que os widgets passam aos gráficos ECharts, sem montar canvas.
const captured: Record<string, unknown> = {};
vi.mock('../../../components/charts/index.js', () => ({
  BarChart: (props: Record<string, unknown>) => {
    captured.bar = props;
    return null;
  },
  HeatmapChart: (props: Record<string, unknown>) => {
    captured.heatmap = props;
    return null;
  },
}));

import {
  AgentPerformanceWidget,
  HeatmapWidget,
  LostReasonsWidget,
  TmqTile,
} from './DashboardExtensions.js';

describe('DashboardExtensions', () => {
  it('mapeia leadsQualified/agent do contrato real', () => {
    render(
      <AgentPerformanceWidget
        data={[
          {
            agent: 'Ana',
            isAi: false,
            leadsAssigned: 10,
            leadsQualified: 4,
            conversionRate: 0.4,
          },
        ]}
      />,
    );
    expect(captured.bar).toMatchObject({
      data: { categories: ['Ana'], series: [{ name: 'Leads Qualificados', data: [4] }] },
    });
  });

  it('mapeia label/count dos motivos de perda', () => {
    render(<LostReasonsWidget data={[{ label: 'Preço', count: 7 }]} />);
    expect(captured.bar).toMatchObject({
      data: { categories: ['Preço'], series: [{ name: 'Perdidos', data: [7] }] },
    });
  });

  it('mapeia heatmap para tuplas [hora, diaDaSemana, contagem]', () => {
    render(<HeatmapWidget data={[{ dayOfWeek: 2, hour: 9, count: 5 }]} />);
    expect(captured.heatmap).toMatchObject({ data: [[9, 2, 5]] });
  });

  it('sem dados não renderiza nada (sem número inventado)', () => {
    const { container } = render(
      <>
        <HeatmapWidget />
        <AgentPerformanceWidget />
        <LostReasonsWidget />
        <TmqTile value={null} />
      </>,
    );
    expect(container.textContent).toBe('');
  });

  it('TmqTile zero é valor real, não ausência', () => {
    render(<TmqTile value={0} />);
    expect(screen.getByText(/0\.0/)).toBeTruthy();
  });

  it('TmqTile um dia usa singular', () => {
    render(<TmqTile value={1} />);
    expect(screen.getByText(/1\.0/)).toBeTruthy();
    expect(screen.getByText('dia')).toBeTruthy();
  });

  it('TmqTile dois dias usa plural', () => {
    render(<TmqTile value={2} />);
    expect(screen.getByText(/2\.0/)).toBeTruthy();
    expect(screen.getByText('dias')).toBeTruthy();
  });

  it('TmqTile meio dia usa plural', () => {
    render(<TmqTile value={0.5} />);
    expect(screen.getByText(/0\.5/)).toBeTruthy();
    expect(screen.getByText('dias')).toBeTruthy();
  });

  it('TmqTile dez dias usa plural', () => {
    render(<TmqTile value={10} />);
    expect(screen.getByText(/10\.0/)).toBeTruthy();
    expect(screen.getByText('dias')).toBeTruthy();
  });

  it('TmqTile três dias usa plural', () => {
    render(<TmqTile value={3} />);
    expect(screen.getByText(/3\.0/)).toBeTruthy();
    expect(screen.getByText('dias')).toBeTruthy();
  });

  it('TmqTile formata dias com uma casa', () => {
    render(<TmqTile value={3.26} />);
    expect(screen.getByText(/3\.3/)).toBeTruthy();
    expect(screen.getByText(/dias/)).toBeTruthy();
  });
});
