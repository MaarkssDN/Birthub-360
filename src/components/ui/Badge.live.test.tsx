import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { Badge } from './Badge.js';

describe('Badge live opt-in (id4130)', () => {
  it('live anuncia status dinâmico com role=status e aria-live=polite', () => {
    render(<Badge live>Ao vivo</Badge>);
    const el = screen.getByRole('status');
    expect(el).toHaveAttribute('aria-live', 'polite');
    expect(el).toHaveTextContent('Ao vivo');
  });

  it('sem live não vira live region (opt-in, sem ruído nos demais usos)', () => {
    render(<Badge>Estático</Badge>);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('os 3 usos dinâmicos do id4130 usam live', () => {
    for (const file of [
      'src/components/ui/LiveStatsWidget.tsx',
      'src/features/dashboard/components/RealtimeFeed.tsx',
      'src/features/dashboard/components/RevenueSignalOrb.tsx',
    ]) {
      expect(readFileSync(file, 'utf8')).toMatch(/<Badge[\s\S]{0,200}?\blive\b/);
    }
  });
});
