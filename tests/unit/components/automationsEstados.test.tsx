import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();

vi.mock('@/features/automations/automations.api.js', () => ({
  ACTIONS: [],
  LEAD_STATUSES: [],
  TRIGGERS: [],
  automationsApi: { list: (...args: unknown[]) => list(...args), update: vi.fn(), remove: vi.fn() },
  describeAutomation: () => 'descrição',
}));
vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { role: 'ADMIN' } }),
}));
vi.mock('@/features/automations/components/ColdCallStatusCard.js', () => ({
  ColdCallStatusCard: () => null,
}));
vi.mock('@/features/automations/components/AutomationDryRunDialog.js', () => ({
  AutomationDryRunDialog: () => null,
}));
vi.mock('@/features/automations/components/AutomationVersionsDialog.js', () => ({
  AutomationVersionsDialog: () => null,
}));

import { Automations } from '@/features/automations/components/Automations.js';

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  list.mockReset();
});

describe('Automations — estados canônicos', () => {
  it('erro sem dados vira alert (não "nenhuma automação") com retry para vazio confirmado', async () => {
    list.mockRejectedValueOnce(new Error('api fora'));
    render(React.createElement(Automations));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar automações');
    expect(screen.queryByText('Nenhuma automação ainda')).not.toBeInTheDocument();
    list.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Nenhuma automação ainda')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma automação ainda');
  });
});
