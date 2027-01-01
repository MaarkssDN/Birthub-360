/**
 * FIX-AUTH-29 (Nera 96): fiação do cliente de auth (`src/lib/auth-client.ts`).
 *
 * Todo teste existente mocka `authClient` inteiro; a configuração real que
 * decide PARA ONDE as chamadas de login/sessão vão nunca era exercitada:
 * `VITE_API_URL` quando definida, senão a origem da página, senão
 * `http://localhost:3000` fora do navegador. Um fallback errado mandaria
 * credencial/sessão para a origem errada sem nenhum teste reprovar.
 * Limite: `createAuthClient`/`inferAdditionalFields` mockados — fixa a
 * configuração montada, não o comportamento da lib nem HTTP/cookie reais.
 * Ressalva de governança: `src/lib/auth-client.ts` fica fora de
 * `src/lib/auth/**`; arquivo criado por critério expresso desta frente,
 * para ciência/G4.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const wiring = vi.hoisted(() => ({
  configs: [] as Array<Record<string, unknown>>,
  pluginSentinel: { id: 'infer-additional-fields-sentinel' },
  clientSentinel: { id: 'auth-client-sentinel' },
}));

vi.mock('better-auth/react', () => ({
  createAuthClient: (config: Record<string, unknown>) => {
    wiring.configs.push(config);
    return wiring.clientSentinel;
  },
}));

vi.mock('better-auth/client/plugins', () => ({
  inferAdditionalFields: () => wiring.pluginSentinel,
}));

async function importAuthClient() {
  vi.resetModules();
  wiring.configs.length = 0;
  return import('../auth-client.js');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('auth-client — fiação da baseURL e do plugin (FIX-AUTH-29)', () => {
  it('VITE_API_URL definida vence a origem da página', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo.com');
    const { authClient } = await importAuthClient();

    expect(wiring.configs).toHaveLength(1);
    expect(wiring.configs[0].baseURL).toBe('https://api.exemplo.com');
    expect(authClient).toBe(wiring.clientSentinel);
  });

  it('sem VITE_API_URL, usa a origem da página (não um host fixo)', async () => {
    vi.stubEnv('VITE_API_URL', '');
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: new URL('https://app.exemplo.com/login'),
      configurable: true,
    });
    try {
      await importAuthClient();
      expect(wiring.configs).toHaveLength(1);
      expect(wiring.configs[0].baseURL).toBe('https://app.exemplo.com');
    } finally {
      Object.defineProperty(window, 'location', {
        value: originalLocation,
        configurable: true,
      });
    }
  });

  it('fora do navegador (sem window), cai para http://localhost:3000', async () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.stubGlobal('window', undefined);
    await importAuthClient();

    expect(wiring.configs).toHaveLength(1);
    expect(wiring.configs[0].baseURL).toBe('http://localhost:3000');
  });

  it('registra exatamente o plugin inferAdditionalFields', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo.com');
    await importAuthClient();

    expect(wiring.configs[0].plugins).toEqual([wiring.pluginSentinel]);
  });
});
