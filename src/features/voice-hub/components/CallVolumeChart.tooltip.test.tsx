import { render, screen } from '@testing-library/react';
import { cloneElement, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

type Formatter = (value: unknown, name: unknown) => unknown;

// jsdom não mede layout: o ResponsiveContainer fica com largura 0 e o gráfico não é desenhado,
// e o hover do tooltip não dispara. Aqui o container repassa dimensões fixas e o Tooltip é
// substituído por uma sonda que chama o formatter real do componente com valores sintéticos.
vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('recharts')>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) =>
      cloneElement(children, { width: 600, height: 192 } as Record<string, number>),
    Tooltip: ({ formatter }: { formatter?: Formatter }) => (
      <div
        data-testid="sonda-tooltip"
        data-numero={JSON.stringify(formatter ? formatter(3, 'calls') : null)}
        data-texto={JSON.stringify(formatter ? formatter('7', 'calls') : null)}
      />
    ),
  };
});

import { CallVolumeChart } from './CallVolumeChart.js';

describe('CallVolumeChart — tooltip e rótulo de dia', () => {
  it('formatter do tooltip devolve o valor e o rótulo "Chamadas registradas"', () => {
    render(
      <CallVolumeChart
        series={[
          { date: '2026-12-11', calls: 2 },
          { date: '2026-12-12', calls: 3 },
        ]}
      />,
    );
    const sonda = screen.getByTestId('sonda-tooltip');
    expect(JSON.parse(sonda.getAttribute('data-numero') ?? 'null')).toEqual([
      3,
      'Chamadas registradas',
    ]);
    expect(JSON.parse(sonda.getAttribute('data-texto') ?? 'null')).toEqual([
      '7',
      'Chamadas registradas',
    ]);
  });

  it('eixo X mostra o dia no formato DD/MM e mantém como veio a data fora de YYYY-MM-DD', () => {
    const { container } = render(
      <CallVolumeChart
        series={[
          { date: '2026-12-11', calls: 2 },
          { date: '2026-12-12', calls: 3 },
          { date: 'invalida', calls: 1 },
        ]}
      />,
    );
    const ticks = Array.from(container.querySelectorAll('text')).map((t) => t.textContent);
    expect(ticks).toContain('11/12');
    expect(ticks).toContain('12/12');
    expect(ticks).toContain('invalida');
  });
});
