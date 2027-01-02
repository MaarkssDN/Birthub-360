/**
 * B-09 (C14, Agente 50 Atlas) — erros de frontend em Integrações.
 * Regressão: `fetch` não lança em erro HTTP, então desconectar WhatsApp/Google
 * marcava "desconectado" mesmo com 403/500 do servidor (falso sucesso), e a
 * carga inicial de Google/Bitrix24 falhava em silêncio, parecendo
 * "desconectado"/"nenhuma conexão". Estes testes travam o comportamento
 * honesto: estado só muda após confirmação e o erro fica visível (toast).
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: toastError, info: vi.fn(), subscribe: vi.fn() },
}));
vi.mock('@/lib/clientLogger', () => ({
  clientLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useBitrixIntegration } from '@/hooks/useBitrixIntegration';
import { useGoogleIntegration } from '@/hooks/useGoogleIntegration';
import { useWhatsAppIntegration } from '@/hooks/useWhatsAppIntegration';

type Route = { ok: boolean; body: unknown };
let routes: Record<string, Route> = {};

function jsonResponse(route: Route) {
  return { ok: route.ok, json: async () => route.body } as Response;
}

beforeEach(() => {
  routes = {};
  toastError.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const route = routes[url];
      if (!route) throw new Error(`rota nao mockada: ${url}`);
      return jsonResponse(route);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('B-09 — hooks de Integrações não fingem sucesso em erro HTTP', () => {
  it('WhatsApp: desconectar com erro do servidor mantém status e avisa', async () => {
    routes['/api/whatsapp/status'] = {
      ok: true,
      body: { success: true, data: { status: 'connected', qr: null } },
    };
    routes['/api/whatsapp/disconnect'] = {
      ok: false,
      body: { success: false, error: 'Sessão ocupada.' },
    };
    const { result } = renderHook(() => useWhatsAppIntegration());
    await waitFor(() => expect(result.current.status).toBe('connected'));

    await act(async () => {
      await result.current.handleDisconnect();
    });

    expect(result.current.status).toBe('connected');
    expect(toastError).toHaveBeenCalledWith('Sessão ocupada.');
    expect(result.current.loading).toBe(false);
  });

  it('WhatsApp: conectar com erro do servidor avisa em vez de silenciar', async () => {
    routes['/api/whatsapp/status'] = {
      ok: true,
      body: { success: true, data: { status: 'disconnected', qr: null } },
    };
    routes['/api/whatsapp/connect'] = { ok: false, body: { success: false } };
    const { result } = renderHook(() => useWhatsAppIntegration());
    await waitFor(() => expect(result.current.status).toBe('disconnected'));

    await act(async () => {
      await result.current.handleConnect();
    });

    expect(toastError).toHaveBeenCalledWith('Não foi possível conectar o WhatsApp.');
  });

  it('Google: desconectar com erro mantém conexão e avisa; status com erro avisa', async () => {
    routes['/api/google/status'] = {
      ok: true,
      body: {
        success: true,
        data: { connected: true, email: 'a@b.com', hasCalendarWriteScope: true },
      },
    };
    routes['/api/google/calendar/upcoming'] = { ok: true, body: { success: true, data: [] } };
    routes['/api/google/disconnect'] = {
      ok: false,
      body: { success: false, error: 'Falha ao revogar.' },
    };
    const { result } = renderHook(() => useGoogleIntegration());
    await waitFor(() => expect(result.current.googleConnected).toBe(true));

    await act(async () => {
      await result.current.handleGoogleDisconnect();
    });

    expect(result.current.googleConnected).toBe(true);
    expect(result.current.googleEmail).toBe('a@b.com');
    expect(toastError).toHaveBeenCalledWith('Falha ao revogar.');
  });

  it('Google: falha ao carregar status não vira "desconectado" silencioso', async () => {
    routes['/api/google/status'] = { ok: false, body: { success: false } };
    renderHook(() => useGoogleIntegration());
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Não foi possível carregar o status do Google.',
      ),
    );
  });

  it('Bitrix24: falha ao carregar conexões avisa em vez de lista vazia silenciosa', async () => {
    routes['/api/bitrix/connections'] = { ok: false, body: { success: false } };
    const { result } = renderHook(() => useBitrixIntegration());
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Não foi possível carregar as conexões do Bitrix24.',
      ),
    );
    expect(result.current.bitrixConnections).toEqual([]);
  });
});
