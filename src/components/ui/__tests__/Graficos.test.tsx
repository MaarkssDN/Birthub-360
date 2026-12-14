import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));

import { ChannelDonut } from '../ChannelDonut.js';
import { CompareBar, DeltaPill } from '../CompareBar.js';
import { FunnelBars } from '../FunnelBars.js';

describe('Gráficos', () => {
  it('FunnelBars é lista sem botão morto e anuncia a proporção da barra', () => {
    render(
      <FunnelBars
        items={[
          { id: 'a', label: 'Leads', value: 100 },
          { id: 'b', label: 'Reuniões', value: 25 },
        ]}
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[1].textContent).toContain('25% do maior valor');
  });

  it('ChannelDonut legenda é lista com percentual pt-BR', () => {
    render(<ChannelDonut data={{ WhatsApp: 1, Email: 7 }} totalLabel="atividades" />);
    expect(screen.getByRole('img', { name: '8 atividades' })).toBeTruthy();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[1].textContent).toContain('12,5%');
  });

  it('CompareBar meter nomeia métrica e série; DeltaPill anuncia direção', () => {
    render(
      <>
        <CompareBar
          label="Receita"
          seriesA={{ label: 'jul', value: 50 }}
          seriesB={{ label: 'ago', value: 100 }}
        />
        <DeltaPill value={-12.5} />
      </>,
    );
    expect(screen.getByRole('meter', { name: 'Receita: jul' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'Receita: ago' })).toBeTruthy();
    expect(screen.getByText(/baixa de/)).toBeTruthy();
    expect(screen.getByText(/-12,5%/)).toBeTruthy();
  });
});
