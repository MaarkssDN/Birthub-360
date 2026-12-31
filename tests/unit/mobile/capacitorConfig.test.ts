import { afterEach, describe, expect, it, vi } from 'vitest';

// FIX-CAPACITOR-20261215 (F1/F2): capacitor.config.ts é fail-closed — sem
// CAPACITOR_SERVER_URL explícita e válida, importar a config (o que o
// `cap sync` faz) falha em vez de embutir uma origem padrão inexistente.
async function loadConfig() {
  vi.resetModules();
  const mod = await import('../../../capacitor.config.js');
  return mod.default;
}

describe('capacitor.config server.url', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('falha sem CAPACITOR_SERVER_URL', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', '');
    vi.stubEnv('CAPACITOR_LOCAL_DEBUG', '');
    await expect(loadConfig()).rejects.toThrow(/CAPACITOR_SERVER_URL é obrigatória/);
  });

  it('aceita https e restringe allowNavigation ao host da origem', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', 'https://app.exemplo.com.br');
    vi.stubEnv('CAPACITOR_LOCAL_DEBUG', '');
    const config = await loadConfig();
    expect(config.server?.url).toBe('https://app.exemplo.com.br/');
    expect(config.server?.cleartext).toBe(false);
    expect(config.server?.allowNavigation).toEqual(['app.exemplo.com.br']);
    expect(config.server?.errorPath).toBe('offline.html');
    expect(config.android?.allowMixedContent).toBe(false);
    expect(config.android?.webContentsDebuggingEnabled).toBe(false);
    expect(config.android?.appendUserAgent).toBe('BirthHub360App');
    expect(config.ios?.appendUserAgent).toBe('BirthHub360App');
    expect(config.server?.androidScheme).toBe('https');
  });

  it('recusa http público mesmo com debug local ligado', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', 'http://app.exemplo.com.br');
    vi.stubEnv('CAPACITOR_LOCAL_DEBUG', '1');
    await expect(loadConfig()).rejects.toThrow(/recusada/);
  });

  it('recusa http de LAN sem CAPACITOR_LOCAL_DEBUG=1', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', 'http://192.168.1.10:3005');
    vi.stubEnv('CAPACITOR_LOCAL_DEBUG', '');
    await expect(loadConfig()).rejects.toThrow(/recusada/);
  });

  it('aceita http de LAN só com debug local explícito, com cleartext', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', 'http://192.168.1.10:3005');
    vi.stubEnv('CAPACITOR_LOCAL_DEBUG', '1');
    const config = await loadConfig();
    expect(config.server?.cleartext).toBe(true);
    expect(config.server?.allowNavigation).toEqual(['192.168.1.10']);
  });

  it('recusa URL inválida e credenciais embutidas', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', 'não-é-url');
    await expect(loadConfig()).rejects.toThrow(/inválida/);
    vi.stubEnv('CAPACITOR_SERVER_URL', 'https://user:senha@app.exemplo.com.br');
    await expect(loadConfig()).rejects.toThrow(/credenciais/);
  });

  it('recusa server.url com path/query (origem, não rota)', async () => {
    vi.stubEnv('CAPACITOR_SERVER_URL', 'https://app.exemplo.com.br/app');
    await expect(loadConfig()).rejects.toThrow(/só a origem/);
    vi.stubEnv('CAPACITOR_SERVER_URL', 'https://app.exemplo.com.br/?x=1');
    await expect(loadConfig()).rejects.toThrow(/só a origem/);
  });
});
