import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CallVolumeChart } from './CallVolumeChart.js';

describe('CallVolumeChart', () => {
  it('mostra estado de carregamento sem número inventado', () => {
    render(<CallVolumeChart series={[]} loading />);
    expect(screen.getByText(/Carregando volume de chamadas/)).toBeTruthy();
  });

  it('mostra erro em vez de zero como dado', () => {
    render(<CallVolumeChart series={[]} error="Sem permissão (ADMIN/GESTOR)." />);
    expect(screen.getByText(/Não foi possível carregar/)).toBeTruthy();
    expect(screen.getByText(/Sem permissão/)).toBeTruthy();
  });

  it('mostra estado vazio quando não há chamada registrada', () => {
    render(
      <CallVolumeChart
        series={[
          { date: '2026-12-11', calls: 0 },
          { date: '2026-12-12', calls: 0 },
        ]}
      />,
    );
    expect(screen.getByText(/Nenhuma chamada registrada no período/)).toBeTruthy();
  });

  it('total de uma chamada usa singular', () => {
    render(<CallVolumeChart series={[{ date: '2026-12-12', calls: 1 }]} />);
    expect(screen.getByText(/1 chamada registrada no período/)).toBeTruthy();
  });

  it('total de duas chamadas usa plural', () => {
    render(<CallVolumeChart series={[{ date: '2026-12-12', calls: 2 }]} />);
    expect(screen.getByText(/2 chamadas registradas no período/)).toBeTruthy();
  });

  it('total de três chamadas usa plural', () => {
    render(<CallVolumeChart series={[{ date: '2026-12-12', calls: 3 }]} />);
    expect(screen.getByText(/3 chamadas registradas no período/)).toBeTruthy();
  });

  it('total de quatro chamadas usa plural', () => {
    render(<CallVolumeChart series={[{ date: '2026-12-12', calls: 4 }]} />);
    expect(screen.getByText(/4 chamadas registradas no período/)).toBeTruthy();
  });

  it('resume o total real do período quando há chamadas', () => {
    render(
      <CallVolumeChart
        series={[
          { date: '2026-12-11', calls: 2 },
          { date: '2026-12-12', calls: 3 },
        ]}
      />,
    );
    expect(screen.getByText(/5 chamadas registradas no período/)).toBeTruthy();
  });
});
