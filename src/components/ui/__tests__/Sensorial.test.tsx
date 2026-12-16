import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TrendingUp } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';

import { Checklist } from '../Checklist.js';
import { KpiCard } from '../KpiCard.js';

afterEach(cleanup);

// WCAG 1.3.3: instrução/estado não pode depender só de cor, forma,
// posição ou som — precisa de equivalente textual.
describe('sensorial — estado sem depender só de cor/sinal (WCAG 1.3.3)', () => {
  it('tendência do KpiCard anuncia alta/baixa, não só sinal e cor', () => {
    render(
      <>
        <KpiCard
          icon={TrendingUp}
          label="Receita sintética"
          value="R$ 10"
          trend={{ value: '12%', isPositive: true }}
        />
        <KpiCard
          icon={TrendingUp}
          label="Churn sintético"
          value="R$ 5"
          trend={{ value: '3%', isPositive: false }}
        />
      </>,
    );
    expect(screen.getByText(/alta de/)).toBeTruthy();
    expect(screen.getByText(/baixa de/)).toBeTruthy();
  });

  it('Checklist: pendente sem check e anunciado; concluído com check', () => {
    const { container } = render(
      <Checklist
        items={[
          { id: 'a', text: 'Item feito', checked: true },
          { id: 'b', text: 'Item aberto' },
        ]}
      />,
    );
    expect(screen.getByText(/\(concluído\)/)).toBeTruthy();
    expect(screen.getByText(/\(pendente\)/)).toBeTruthy();
    // Só o concluído tem o ícone de check (forma distingue, não só a cor).
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });
});
