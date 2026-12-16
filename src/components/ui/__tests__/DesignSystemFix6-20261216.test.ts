import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ActionPlanSteps } from '../ActionPlanSteps.js';
import { CompareTable } from '../CompareTable.js';
import { Timeline } from '../Timeline.js';

afterEach(() => {
  cleanup();
});

describe('Timeline — lista e canal em texto (FIX-DESIGN-SYSTEM-6)', () => {
  it('itens são listitem com canal anunciado, sem paleta crua', () => {
    const { container } = render(
      React.createElement(Timeline, {
        items: [
          { id: '1', title: 'Mensagem recebida', timestamp: '10:00', type: 'whatsapp' },
          { id: '2', title: 'Status alterado', timestamp: '11:00', type: 'status_change' },
        ],
      }),
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('WhatsApp:');
    expect(items[1]).toHaveTextContent('Mudança de status:');
    expect(container.innerHTML).not.toMatch(/text-(blue|green|amber)-/);
  });
});

describe('CompareTable — cabeçalhos e tom em texto', () => {
  it('linha/grupo são th com scope, caption presente, melhor/pior anunciados', () => {
    render(
      React.createElement(CompareTable, {
        columns: [{ key: 'a', label: 'Plano A' }],
        rows: [
          {
            id: 'r1',
            group: 'Conversão',
            label: 'Taxa',
            cells: [{ value: '42%', tone: 'melhor' }],
          },
          { id: 'r2', label: 'Custo', cells: [{ value: 'R$ 9', tone: 'pior' }] },
        ],
      }),
    );
    expect(screen.getByRole('columnheader', { name: 'Conversão' })).toHaveAttribute(
      'scope',
      'colgroup',
    );
    expect(screen.getByRole('rowheader', { name: 'Taxa' })).toBeInTheDocument();
    expect(screen.getByText(/Tabela comparativa de métricas/)).toBeInTheDocument();
    expect(screen.getByText('42%')).toHaveTextContent('(melhor valor)');
    expect(screen.getByText('R$ 9')).toHaveTextContent('(pior valor)');
  });
});

describe('ActionPlanSteps — detalhes como definição', () => {
  it('label/value viram term/definition', () => {
    render(
      React.createElement(ActionPlanSteps, {
        steps: [
          {
            id: 's1',
            text: 'Ligar para o lead',
            details: [{ label: 'Prazo', value: 'Hoje' }],
          },
        ],
      }),
    );
    expect(screen.getByRole('term')).toHaveTextContent('Prazo');
    expect(screen.getByRole('definition')).toHaveTextContent('Hoje');
  });
});
