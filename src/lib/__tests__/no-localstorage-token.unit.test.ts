/**
 * FIX-AUTH-6-20261216 (Nera 96) — nenhum Bearer vindo de localStorage.
 * Mesmo com um 'token' velho gravado no navegador, as chamadas autenticam só
 * pelo cookie de sessão httpOnly (credentials: 'include').
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiFetch } from '../api.js';
import { sseRequestInit } from '../sse.js';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem('token');
});

describe('sem token de localStorage', () => {
  it('sseRequestInit não envia Authorization mesmo com token gravado', () => {
    localStorage.setItem('token', 'token-velho');
    const init = sseRequestInit({ prompt: 'oi' });
    expect(init.credentials).toBe('include');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('apiFetch não envia Authorization mesmo com token gravado', async () => {
    localStorage.setItem('token', 'token-velho');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/api/ping');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.credentials).toBe('include');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });
});
