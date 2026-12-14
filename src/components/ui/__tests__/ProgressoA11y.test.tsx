import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CompareBar } from '../CompareBar.js';
import { FunnelBars } from '../FunnelBars.js';
import { GamificationWidget } from '../GamificationWidget.js';

describe('ProgressoA11y', () => {
  it('GamificationWidget expõe progressbar de XP nomeado com valor', () => {
    render(
      <GamificationWidget
        nextLevelXp={2000}
        show3DCore={false}
        sellerScore={{
          sellerName: 'Sintético',
          totalPoints: 500,
          level: 2,
          levelTitle: 'Teste',
          callsCount: 0,
          meetingsCount: 0,
          qualifiedCount: 0,
          dealsClosed: 0,
          wonRevenue: 0,
          badges: [],
          streakDays: 0,
        }}
      />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Progresso para o nível 3' });
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('2000');
    expect(bar.getAttribute('aria-valuenow')).toBe('500');
    expect(bar.getAttribute('aria-valuetext')).toContain('25%');
  });

  it('CompareBar expõe meters com valor, máximo e texto formatado', () => {
    render(
      <CompareBar
        label="Receita"
        seriesA={{ label: 'Julho', value: 100 }}
        seriesB={{ label: 'Agosto', value: 250 }}
      />,
    );
    const a = screen.getByRole('meter', { name: 'Receita: Julho' });
    expect(a.getAttribute('aria-valuenow')).toBe('100');
    expect(a.getAttribute('aria-valuemax')).toBe('250');
    expect(a.getAttribute('aria-valuetext')).toBe('100');
    expect(
      screen.getByRole('meter', { name: 'Receita: Agosto' }).getAttribute('aria-valuenow'),
    ).toBe('250');
  });

  it('FunnelBars anuncia rótulo e valor em lista, sem botão morto nem img aninhado', () => {
    render(<FunnelBars items={[{ id: 'a', label: 'Leads', value: 42 }]} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('listitem').textContent).toContain('42');
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('meter')).toBeNull();
  });
});
