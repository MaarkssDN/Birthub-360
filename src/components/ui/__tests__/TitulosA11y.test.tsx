import { cleanup, render, screen } from '@testing-library/react';
import { TrendingUp } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { Alert } from '../Alert.js';
import { ContextualTip } from '../ContextualTip.js';
import { KpiCard } from '../KpiCard.js';

afterEach(() => cleanup());

describe('TitulosA11y', () => {
  it('Alert: título não vira heading arbitrário (h5) no sumário', () => {
    render(
      <Alert severity="warning" title="Atenção sintética">
        Corpo do alerta
      </Alert>,
    );
    expect(screen.getByText('Atenção sintética')).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Atenção sintética');
  });

  it('KpiCard: valor não é heading, inclusive dentro do button', () => {
    render(
      <KpiCard icon={TrendingUp} label="Receita sintética" value="R$ 10" onSelect={() => {}} />,
    );
    expect(screen.queryByRole('heading')).toBeNull();
    const button = screen.getByRole('button');
    expect(button.textContent).toContain('R$ 10');
    expect(button.textContent).toContain('Receita sintética');
  });

  it('ContextualTip: título da dica não é heading arbitrário (h4)', () => {
    render(<ContextualTip id="dica-1" title="Dica sintética" description="Detalhe" />);
    expect(screen.getByText('Dica sintética')).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
  });
});
