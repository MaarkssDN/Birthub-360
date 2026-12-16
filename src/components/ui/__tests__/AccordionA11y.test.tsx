import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ContextualTip } from '../ContextualTip.js';
import { GamificationWidget } from '../GamificationWidget.js';

describe('AccordionA11y', () => {
  it('ContextualTip liga aria-controls à região nomeada e alterna expanded', () => {
    render(<ContextualTip id="t1" title="Dica teste" description="Detalhe sintético" />);
    const toggle = screen.getByRole('button', { name: 'Recolher dica' });
    const region = screen.getByRole('region', { name: 'Detalhes: Dica teste' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe(region.id);
    fireEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: 'Expandir dica' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(screen.queryByRole('region', { name: 'Detalhes: Dica teste' })).toBeNull();
  });

  it('GamificationWidget liga aria-controls ao painel de missões', () => {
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
    const toggle = screen.getByRole('button', { name: 'Missões & Badges (abrir)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    const panel = screen.getByRole('region', { name: 'Missões e conquistas' });
    const close = screen.getByRole('button', { name: 'Missões & Badges (fechar)' });
    expect(close.getAttribute('aria-expanded')).toBe('true');
    expect(close.getAttribute('aria-controls')).toBe(panel.id);
  });
});
