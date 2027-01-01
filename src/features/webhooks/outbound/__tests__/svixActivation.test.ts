import { describe, expect, it, vi } from 'vitest';
import { activateSvixOutbound, modeResolver } from '../activation.js';
import { SvixClient } from '../svixClient.js';

describe('preparação de ativação Svix', () => {
  it('sem configuração no ambiente, nada é registrado (dormente)', () => {
    const mesh = { subscribe: vi.fn() };
    const result = activateSvixOutbound({
      mesh,
      flags: { isEnabled: async () => true },
      env: {},
    });
    expect(result).toBeNull();
    expect(mesh.subscribe).not.toHaveBeenCalled();
  });

  it('configuração parcial falha fechado', () => {
    const mesh = { subscribe: vi.fn() };
    expect(() =>
      activateSvixOutbound({
        mesh,
        flags: { isEnabled: async () => false },
        env: { SVIX_SERVER_URL: 'http://127.0.0.1:8071' },
      }),
    ).toThrow(/fail-closed/);
  });

  it('com cliente sintético, registra consumidor nos 4 tipos do catálogo', () => {
    const mesh = { subscribe: vi.fn() };
    const client = new SvixClient({
      baseUrl: 'http://127.0.0.1:8071',
      authToken: 'jwt-sintetico',
      fetchFn: vi.fn() as unknown as typeof fetch,
    });
    const result = activateSvixOutbound({
      mesh,
      flags: { isEnabled: async () => false },
      client,
    });
    expect(result?.portalRouter).toBeDefined();
    expect(mesh.subscribe).toHaveBeenCalledTimes(4);
    expect(mesh.subscribe.mock.calls.map((c) => c[2])).toEqual([
      'svix-outbound',
      'svix-outbound',
      'svix-outbound',
      'svix-outbound',
    ]);
  });

  it('modeResolver: on vence shadow, shadow vence off', async () => {
    const flags = (on: boolean, shadow: boolean) => ({
      isEnabled: async (key: string) =>
        key === 'webhooks_svix_outbound' ? on : shadow,
    });
    await expect(modeResolver(flags(true, true))('org-a')).resolves.toBe('on');
    await expect(modeResolver(flags(false, true))('org-a')).resolves.toBe('shadow');
    await expect(modeResolver(flags(false, false))('org-a')).resolves.toBe('off');
  });
});
