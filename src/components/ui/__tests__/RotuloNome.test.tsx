import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GamificationWidget } from '../GamificationWidget.js';

describe('RotuloNome (WCAG 2.5.3)', () => {
  it('nome acessível do toggle contém o rótulo visível no início', () => {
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
    const toggle = screen.getByRole('button', { name: /^Missões & Badges/ });
    expect(toggle.textContent).toContain('Missões & Badges');
    expect(toggle.getAttribute('aria-label')?.startsWith('Missões & Badges')).toBe(true);
  });
});
