import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Jade 48 fatia 1b passo 5 (painel — Cadu 41): prévia sem PII, merge por duplicado com
 * chave idempotente derivada do planHash + TOCTOU, ignore do grupo e reversão do
 * journal. API mockada, dados sintéticos.
 */
const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
vi.mock('../../../../lib/api', () => ({
  api: {
    get: (...args: unknown[]) => apiGetMock(...args),
    post: (...args: unknown[]) => apiPostMock(...args),
  },
}));

const { ContactDedupPanel } = await import('../ContactDedupPanel.js');

const group = {
  memberIds: ['contato-a', 'contato-b'],
  tier: 'A',
  preselected: true,
  suggestedSurvivorId: 'contato-a',
  reasons: ['EMAIL'],
  planHash: 'hash-do-plano',
  fingerprint: 'fingerprint-1',
  strongKeys: ['email:hash'],
  expiresAt: '2026-12-13T12:30:00.000Z',
  members: [
    { id: 'contato-a', updatedAt: '2026-12-13T10:00:00.000Z', companyId: 'empresa-1' },
    { id: 'contato-b', updatedAt: '2026-12-13T10:05:00.000Z', companyId: 'empresa-1' },
  ],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ContactDedupPanel', () => {
  it('mostra o grupo da prévia com tier, motivo e sobrevivente sugerido', async () => {
    apiGetMock.mockResolvedValue({ groups: [group], truncated: false });
    render(<ContactDedupPanel />);

    expect(await screen.findByText(/Tier A/)).toBeTruthy();
    expect(screen.getByText(/mesmo e-mail/)).toBeTruthy();
    expect(screen.getByText('Sugerido')).toBeTruthy();
    expect(screen.getByText(/1 grupo\(s\) · 1 contato\(s\) a mesclar/)).toBeTruthy();
  });

  it('mescla com confirmação, chave idempotente do planHash e TOCTOU da prévia', async () => {
    apiGetMock
      .mockResolvedValueOnce({ groups: [group], truncated: false })
      .mockResolvedValue({ groups: [], truncated: false });
    apiPostMock.mockResolvedValue({
      id: 'journal-1',
      status: 'EXECUTED',
      revertExpiresAt: '2027-01-12T00:00:00.000Z',
    });
    render(<ContactDedupPanel />);

    fireEvent.click(await screen.findByRole('button', { name: /Mesclar grupo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mesclar' }));

    await waitFor(() => expect(apiPostMock).toHaveBeenCalledTimes(1));
    expect(apiPostMock).toHaveBeenCalledWith('/api/contacts/dedup/merge', {
      survivorId: 'contato-a',
      duplicateId: 'contato-b',
      idempotencyKey: 'painel-hash-do-plano-contato-b',
      expectedUpdatedAt: {
        survivor: '2026-12-13T10:00:00.000Z',
        duplicate: '2026-12-13T10:05:00.000Z',
      },
      reasons: ['EMAIL'],
    });
    // Journal da sessão aparece com reversão disponível.
    expect(await screen.findByRole('button', { name: /Reverter/ })).toBeTruthy();
  });

  it('ignorar grupo chama /ignore com membros e chaves fortes', async () => {
    apiGetMock
      .mockResolvedValueOnce({ groups: [group], truncated: false })
      .mockResolvedValue({ groups: [], truncated: false });
    apiPostMock.mockResolvedValue({ id: 'ignore-1' });
    render(<ContactDedupPanel />);

    fireEvent.click(await screen.findByRole('button', { name: /Ignorar grupo/ }));

    await waitFor(() => expect(apiPostMock).toHaveBeenCalledTimes(1));
    expect(apiPostMock).toHaveBeenCalledWith('/api/contacts/dedup/ignore', {
      memberIds: ['contato-a', 'contato-b'],
      strongKeys: ['email:hash'],
      reason: 'Ignorado no painel de deduplicação',
    });
  });

  it('falha na prévia mostra erro com retry, não lista vazia', async () => {
    apiGetMock.mockRejectedValue(new Error('Sem permissão'));
    render(<ContactDedupPanel />);

    expect(await screen.findByText(/Não foi possível carregar duplicados/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy();
  });
});
