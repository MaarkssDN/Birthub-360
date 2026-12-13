import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  list: vi.fn(),
  activationStatus: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock('../../apiKeys.api.js', () => ({ apiKeysApi: apiMock }));
vi.mock('../../../../lib/toast.js', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ApiKeysPanel } from '../ApiKeysPanel.js';

const statusOff = {
  globalKillSwitchEnabled: false,
  organizationFlagEnabled: false,
  effectiveEnabled: false,
  organizationFlagKey: 'API_KEY_ACCESS_ENABLED',
  scopes: {
    grantable: ['leads:read', 'leads:write', 'contacts:read'],
    reserved: ['webhooks:manage'],
  },
  legacySummary: { total: 2, legacyInert: 1 },
};

const legacyKey = {
  id: 'k-legacy',
  name: 'chave antiga',
  scopes: [],
  legacyInert: true,
  legacyReason: 'empty' as const,
  invalidScopes: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.list.mockResolvedValue({
    keys: [legacyKey],
    legacySummary: { total: 1, legacyInert: 1 },
  });
  apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
});

describe('ApiKeysPanel', () => {
  it('mostra travas desligadas, aviso de legadas e reservado não selecionável', async () => {
    render(<ApiKeysPanel />);

    expect(await screen.findByText('Kill switch global')).toBeTruthy();
    expect(screen.getAllByText('Desligada')).toHaveLength(3);
    expect(screen.getByText(/Esta tela não ativa nada/)).toBeTruthy();
    expect(screen.getByText(/1 chave\(s\) legada\(s\)/)).toBeTruthy();
    expect(screen.getByText('Legada inerte')).toBeTruthy();

    const reserved = screen.getByLabelText('webhooks:manage reservado') as HTMLInputElement;
    expect(reserved.disabled).toBe(true);
    expect(screen.getByText(/webhooks:manage \(reservado\)/)).toBeTruthy();
  });

  it('chave bruta só aparece após criar, uma única vez', async () => {
    apiMock.create.mockResolvedValue({
      key: {
        ...legacyKey,
        id: 'k-new',
        name: 'parceiro',
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      },
      rawKey: 'bhk_segredo-de-teste',
    });
    render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');
    expect(screen.queryByText('bhk_segredo-de-teste')).toBeNull();

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'parceiro' } });
    fireEvent.click(screen.getByLabelText('leads:read'));
    fireEvent.click(screen.getByRole('button', { name: /Criar chave/ }));

    expect(await screen.findByText('bhk_segredo-de-teste')).toBeTruthy();
    expect(screen.getByText(/não será mostrada novamente/)).toBeTruthy();
    expect(apiMock.create).toHaveBeenCalledWith({
      name: 'parceiro',
      scopes: ['leads:read'],
      expiresInDays: null,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByText('bhk_segredo-de-teste')).toBeNull());
  });

  it('erro do backend aparece sem sucesso simulado', async () => {
    apiMock.list.mockRejectedValue(new Error('Sem permissão.'));
    render(<ApiKeysPanel />);

    expect(await screen.findByText('Sem permissão.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('revogar exige confirmação', async () => {
    apiMock.revoke.mockResolvedValue({ success: true });
    render(<ApiKeysPanel />);
    await screen.findByText('chave antiga');

    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave chave antiga' }));
    expect(apiMock.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar revogação' }));
    await waitFor(() => expect(apiMock.revoke).toHaveBeenCalledWith('k-legacy'));
  });
});
