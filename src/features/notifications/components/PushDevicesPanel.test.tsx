import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listOwn, initNativePushRegistration, toastSuccess, toastError } = vi.hoisted(() => ({
  listOwn: vi.fn(async () => ({ items: [] })),
  initNativePushRegistration: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../pushDevices.api.js', () => ({
  pushDevicesApi: { listOwn, updatePreferences: vi.fn() },
}));
vi.mock('../pushRegistration.js', () => ({ initNativePushRegistration }));
vi.mock('../../../lib/toast.js', () => ({
  toast: { success: toastSuccess, error: toastError },
}));

import { PushDevicesPanel } from './PushDevicesPanel.js';

describe('PushDevicesPanel — ativar push neste aparelho (OP-005)', () => {
  beforeEach(() => {
    listOwn.mockClear();
    initNativePushRegistration.mockReset();
    toastSuccess.mockClear();
    toastError.mockClear();
  });

  it.each([
    ['registered', 'success', 'Aparelho registrado para push.'],
    ['permission_denied', 'error', 'Permissão de notificações negada neste aparelho.'],
    ['unsupported', 'error', 'Push nativo só está disponível no aplicativo Android/iOS.'],
    ['registration_error', 'error', 'Não foi possível registrar este aparelho para push.'],
  ])('status %s mostra o toast %s sem afirmar entrega', async (status, kind, message) => {
    initNativePushRegistration.mockResolvedValue({ status, platform: 'android' });
    render(<PushDevicesPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar push neste aparelho/ }));
    await waitFor(() => {
      expect(kind === 'success' ? toastSuccess : toastError).toHaveBeenCalledWith(message);
    });
  });

  it('exceção no registro nativo vira erro visível, sem travar o painel', async () => {
    initNativePushRegistration.mockRejectedValue(new Error('plugin ausente'));
    render(<PushDevicesPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar push neste aparelho/ }));
    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(
        'Não foi possível registrar este aparelho para push.',
      );
    });
  });
});
