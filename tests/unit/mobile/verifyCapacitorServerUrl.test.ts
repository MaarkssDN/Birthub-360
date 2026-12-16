import { describe, expect, it, vi } from 'vitest';

// @ts-expect-error script .mjs sem tipos, importado direto para teste
import { verifyCapacitorServerUrl } from '../../../scripts/mobile/verify-capacitor-server-url.mjs';

describe('verifyCapacitorServerUrl', () => {
  it('reprova URL ausente ou http público', async () => {
    await expect(verifyCapacitorServerUrl('')).rejects.toThrow(/ausente/);
    await expect(verifyCapacitorServerUrl('http://app.exemplo.com.br')).rejects.toThrow(/https/);
    await expect(verifyCapacitorServerUrl('https://app.exemplo.com.br/app')).rejects.toThrow(/só a origem/);
  });

  it('reprova host que não resolve DNS (NXDOMAIN)', async () => {
    const lookup = vi.fn(async () => {
      const err = new Error('getaddrinfo ENOTFOUND') as Error & { code: string };
      err.code = 'ENOTFOUND';
      throw err;
    });
    await expect(
      verifyCapacitorServerUrl('https://app.exemplo.com.br', {}, { lookup }),
    ).rejects.toThrow(/não resolve DNS/);
  });

  it('reprova origem HTTPS com 5xx e aceita resposta saudável', async () => {
    const lookup = vi.fn(async () => ({ address: '203.0.113.10' }));
    const fetch500 = vi.fn(async () => ({ status: 503 }));
    await expect(
      verifyCapacitorServerUrl('https://app.exemplo.com.br', {}, { lookup, fetch: fetch500 }),
    ).rejects.toThrow(/503/);

    const fetchOk = vi.fn(async () => ({ status: 200 }));
    await expect(
      verifyCapacitorServerUrl('https://app.exemplo.com.br', {}, { lookup, fetch: fetchOk }),
    ).resolves.toEqual({ url: 'https://app.exemplo.com.br/', status: 200 });
  });

  it('debug local com host privado pula verificação pública', async () => {
    const lookup = vi.fn(async () => {
      throw new Error('não deveria consultar DNS');
    });
    await expect(
      verifyCapacitorServerUrl(
        'http://192.168.1.10:3005',
        { CAPACITOR_LOCAL_DEBUG: '1' },
        { lookup },
      ),
    ).resolves.toEqual({ url: 'http://192.168.1.10:3005/', skipped: 'debug-local' });
    expect(lookup).not.toHaveBeenCalled();
  });
});
