// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Notifications, alertLabel } from '../Notifications.js';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  alerts: vi.fn(),
  preferences: vi.fn(),
  ackAlert: vi.fn(),
  resolveAlert: vi.fn(),
  savePreference: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../../notifications.api.js', () => ({
  notificationsApi: api,
  relativeTime: () => 'agora',
}));
vi.mock('../../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', role: 'ADMIN' } }),
}));
vi.mock('../../../../hooks/useBrandAccent.js', () => ({
  useBrandAccent: () => ({ bg: 'bg-brand' }),
}));
vi.mock('../../../../components/ui/ConfirmDialog.js', () => ({
  useConfirmDialog: () => ({ confirm: vi.fn(async () => true), dialog: null }),
}));

class FakeEventSource {
  onmessage: unknown = null;
  close() {}
}

const occurrence = {
  id: 'a1',
  dedupKey: 'k1',
  severity: 'P0',
  alertname: 'BitrixSyncFailuresHigh',
  state: 'aberta',
  repetitions: 3,
  responsavel: 'Equipe',
  recurrenceCount: 0,
  simulatedDispatches: [],
};

describe('Notifications — alertas K4/K1/K2 (aceite Marcelo 00:19)', () => {
  beforeEach(() => {
    vi.stubGlobal('EventSource', FakeEventSource);
    api.list.mockResolvedValue({ items: [], unread: 0 });
    api.preferences.mockResolvedValue({ preferences: [] });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('falha simulada: erro visível com Tentar novamente, inbox acessível, retry recarrega', async () => {
    api.alerts
      .mockRejectedValueOnce(new Error('rede indisponível'))
      .mockResolvedValueOnce({ occurrences: [occurrence] });
    render(<Notifications />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar os alertas');
    expect(alert).toHaveTextContent('rede indisponível');
    // Restante da caixa continua acessível durante a falha.
    expect(screen.getByLabelText('Buscar notificações')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    // K1: severidade por texto; K2: rótulo claro, sem nome técnico cru.
    expect(await screen.findByText('P0 · Crítico')).toBeInTheDocument();
    expect(screen.getByText('Falhas de sincronização do Bitrix em alta')).toBeInTheDocument();
    expect(screen.queryByText(/BitrixSyncFailuresHigh/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ausência de alertas é estado próprio, distinto de falha', async () => {
    api.alerts.mockResolvedValue({ occurrences: [] });
    render(<Notifications />);
    expect(await screen.findByText('Nenhum alerta no momento.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('alertLabel humaniza nome desconhecido sem inventar significado', () => {
    expect(alertLabel('QueueDepthHigh')).toBe('Queue Depth High');
    expect(alertLabel('BitrixDriftScanIncomplete')).toBe(
      'Verificação de divergências do Bitrix incompleta',
    );
  });
});
