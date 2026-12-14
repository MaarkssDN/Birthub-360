import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DealCard } from '../DealsGrid.js';
import { Timeline } from '../Timeline.js';

describe('DatasNumeros', () => {
  it('Timeline usa <time dateTime> quando o ISO é fornecido', () => {
    const { container } = render(
      <Timeline
        items={[
          {
            id: '1',
            title: 'Cliente respondeu',
            timestamp: '13/12 às 10:00',
            dateTime: '2026-12-13T10:00:00-03:00',
            type: 'whatsapp',
          },
          { id: '2', title: 'Sem ISO', timestamp: 'ontem' },
        ]}
      />,
    );
    const times = container.querySelectorAll('time');
    expect(times).toHaveLength(2);
    expect(times[0].getAttribute('datetime')).toBe('2026-12-13T10:00:00-03:00');
    expect(times[0].textContent).toBe('13/12 às 10:00');
    expect(times[1].hasAttribute('datetime')).toBe(false);
  });

  it('DealCard anuncia o contexto do valor monetário', () => {
    render(
      <DealCard
        deal={{
          id: '1',
          title: 'Contrato anual',
          status: 'open',
          statusLabel: 'Aberto',
          value: 12000,
        }}
      />,
    );
    expect(screen.getByText('Valor do negócio:')).toBeTruthy();
    expect(screen.getByText(/R\$\s*12\.000/)).toBeTruthy();
  });

  it('percentual pt-BR usa vírgula decimal', () => {
    const formatted = (12.5).toLocaleString('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    expect(`${formatted}%`).toBe('12,5%');
  });
});
