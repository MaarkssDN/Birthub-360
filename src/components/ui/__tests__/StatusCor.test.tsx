import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CompareTable } from '../CompareTable.js';
import { GamificationWidget } from '../GamificationWidget.js';
import { Timeline } from '../Timeline.js';

describe('StatusCor', () => {
  it('Timeline anuncia o tipo/canal, não só ícone+cor', () => {
    render(
      <Timeline
        items={[
          { id: '1', title: 'Cliente respondeu', timestamp: '10:00', type: 'whatsapp' },
          { id: '2', title: 'Prazo vencendo', timestamp: '11:00', type: 'alert' },
        ]}
      />,
    );
    expect(screen.getByText('WhatsApp:')).toBeTruthy();
    expect(screen.getByText('Alerta:')).toBeTruthy();
  });

  it('CompareTable anuncia melhor/pior, não só cor+negrito', () => {
    render(
      <CompareTable
        columns={[{ key: 'a', label: 'A' }]}
        rows={[
          { id: '1', label: 'Conversão', cells: [{ value: '10%', tone: 'melhor' }] },
          { id: '2', label: 'Churn', cells: [{ value: '5%', tone: 'pior' }] },
        ]}
      />,
    );
    expect(screen.getByText('(melhor)')).toBeTruthy();
    expect(screen.getByText('(pior)')).toBeTruthy();
  });

  it('GamificationWidget anuncia missão concluída, não só check+cor', () => {
    render(
      <GamificationWidget
        nextLevelXp={2000}
        show3DCore={false}
        sellerScore={{
          sellerName: 'Sintético',
          totalPoints: 500,
          level: 2,
          levelTitle: 'Teste',
          callsCount: 10,
          meetingsCount: 0,
          qualifiedCount: 0,
          dealsClosed: 0,
          wonRevenue: 0,
          badges: [],
          streakDays: 0,
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Missões & Badges (abrir)' }));
    expect(screen.getByText('(concluída)')).toBeTruthy();
  });
});
