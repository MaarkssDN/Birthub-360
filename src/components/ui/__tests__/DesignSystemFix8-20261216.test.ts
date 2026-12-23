import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Bug } from 'lucide-react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FindingsList } from '../FindingsList.js';

vi.mock('../../hooks/useFeatureFlags.js', () => ({
  useFeatureFlag: () => true,
}));
vi.mock('../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ playbook: undefined }),
}));

import { BugReportButton } from '../BugReportButton.js';

afterEach(() => {
  cleanup();
});

describe('FindingsList — leitura, não controle (FIX-DESIGN-SYSTEM-8)', () => {
  it('itens são listitem com tom em texto e nenhum botão falso', () => {
    render(
      React.createElement(FindingsList, {
        items: [
          { id: '1', tone: 'win', icon: Bug, text: 'Conversão subiu' },
          { id: '2', tone: 'gap', icon: Bug, text: 'Follow-up atrasado' },
        ],
      }),
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Ponto positivo:');
    expect(items[1]).toHaveTextContent('Lacuna:');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('BugReportButton — diálogo e ids únicos', () => {
  it('botão anuncia diálogo e campos têm label associado por id único', () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(BugReportButton, { key: 'a' }),
        React.createElement(BugReportButton, { key: 'b' }),
      ),
    );
    const triggers = screen.getAllByRole('button', { name: 'Reportar um problema' });
    expect(triggers).toHaveLength(2);
    expect(triggers[0]).toHaveAttribute('aria-haspopup', 'dialog');
    expect(triggers[0]).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(triggers[0]);
    expect(screen.getByRole('dialog', { name: 'Reportar um problema' })).toBeInTheDocument();
    expect(screen.getByLabelText('Título')).toBeInTheDocument();
    expect(screen.getByLabelText('O que aconteceu?')).toBeInTheDocument();
    expect(screen.getByLabelText('Gravidade')).toBeInTheDocument();
  });
});
