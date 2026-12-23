import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = {
  bitrixConnection: { findMany: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

vi.mock('@/config/env', () => ({
  env: { BITRIX24_WEBHOOK_URL: null, BITRIX24_WEBHOOK_URL_ORG_ALLOWLIST: '' },
}));

const conn = (webhookUrl: string) => ({ webhookUrl });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getBitrixSettings — PEND-170 fail-closed multi-portal', () => {
  it('conexão única → devolve o webhookUrl dela', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([conn('https://portal-a.bitrix24.com.br/rest/1/token/')]);
    const { getBitrixSettings } = await import('../settings.js');
    const s = await getBitrixSettings('org-1');
    expect(s.webhookUrl).toBe('https://portal-a.bitrix24.com.br/rest/1/token/');
    expect(s.usable).toBe(true);
    expect(s.enabled).toBe(true);
    expect(s.ambiguousConnections).toBe(false);
  });

  it('múltiplas conexões → webhookUrl null + ambiguousConnections (nunca escolhe portal)', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([
      conn('https://portal-a/rest/'),
      conn('https://portal-b/rest/'),
    ]);
    const { getBitrixSettings } = await import('../settings.js');
    const s = await getBitrixSettings('org-1');
    expect(s.webhookUrl).toBeNull();
    expect(s.enabled).toBe(true); // há configuração — só não há portal inequívoco
    expect(s.ambiguousConnections).toBe(true);
    expect(s.usable).toBe(false); // enabled=true não é chamável sem portal inequívoco
  });

  it('zero conexões → webhookUrl null, enabled false', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([]);
    const { getBitrixSettings } = await import('../settings.js');
    const s = await getBitrixSettings('org-1');
    expect(s.webhookUrl).toBeNull();
    expect(s.enabled).toBe(false);
    expect(s.ambiguousConnections).toBe(false);
  });
});


describe('getBitrixSettings — credencial malformada falha fechada', () => {
  it('conexão única legada malformada → enabled true, webhookUrl null, usable false', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([
      conn('https://portal-a.bitrix24.com.br/rest/1/token/?debug=1'),
    ]);
    const { getBitrixSettings } = await import('../settings.js');
    const s = await getBitrixSettings('org-1');
    expect(s.webhookUrl).toBeNull();
    expect(s.enabled).toBe(true);
    expect(s.usable).toBe(false);
  });
});
