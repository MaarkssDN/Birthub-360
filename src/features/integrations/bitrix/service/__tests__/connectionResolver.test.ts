import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const prismaMock = {
  bitrixConnection: { findFirst: vi.fn(), findMany: vi.fn() },
  bitrixSyncLog: { findMany: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

const ORG = 'org-1';
const LEAD = 'lead-1';
const conn = (id: string) => ({ id, webhookUrl: `https://portal-${id}/rest/`, label: id });

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.bitrixSyncLog.findMany.mockResolvedValue([]);
});

describe('connectionResolver — PEND-170 fail-closed', () => {
  it('connectionId explícito de OUTRO tenant é recusado (nunca cai para outra conexão)', async () => {
    prismaMock.bitrixConnection.findFirst.mockResolvedValue(null);
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    await expect(
      resolveBitrixConnectionForLead(ORG, LEAD, { connectionId: 'conn-de-outra-org' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.bitrixSyncLog.findMany).not.toHaveBeenCalled();
  });

  it('connectionId explícito válido retorna a conexão sem consultar evidência', async () => {
    prismaMock.bitrixConnection.findFirst.mockResolvedValue(conn('conn-9'));
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    const resolved = await resolveBitrixConnectionForLead(ORG, LEAD, {
      connectionId: 'conn-9',
    });
    expect(resolved.id).toBe('conn-9');
    expect(prismaMock.bitrixSyncLog.findMany).not.toHaveBeenCalled();
  });

  it('evidência de sync em UMA conexão resolve para ela mesmo com várias conexões na org', async () => {
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([{ connectionId: 'conn-2' }]);
    prismaMock.bitrixConnection.findFirst.mockResolvedValue(conn('conn-2'));
    prismaMock.bitrixConnection.findMany.mockResolvedValue([conn('conn-1'), conn('conn-2')]);
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    const resolved = await resolveBitrixConnectionForLead(ORG, LEAD);
    expect(resolved.id).toBe('conn-2');
    expect(prismaMock.bitrixConnection.findMany).not.toHaveBeenCalled();
  });

  it('evidência de sync em MAIS DE UMA conexão → 409 por ambiguidade', async () => {
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([
      { connectionId: 'conn-1' },
      { connectionId: 'conn-2' },
    ]);
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    await expect(resolveBitrixConnectionForLead(ORG, LEAD)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('sem evidência e com conexão única → resolve por eliminação', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([conn('conn-1')]);
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    const resolved = await resolveBitrixConnectionForLead(ORG, LEAD);
    expect(resolved.id).toBe('conn-1');
  });

  it('sem evidência e com múltiplas conexões → 409 (nunca "o portal mais antigo")', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([conn('conn-1'), conn('conn-2')]);
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    await expect(resolveBitrixConnectionForLead(ORG, LEAD)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('sem conexão nenhuma → 400 "não conectado"', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([]);
    const { resolveBitrixConnectionForLead, resolveUnambiguousBitrixConnection } = await import(
      '../connectionResolver.js'
    );
    await expect(resolveBitrixConnectionForLead(ORG, LEAD)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(resolveUnambiguousBitrixConnection(ORG)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('evidência só conta log success/skipped — tentativa failed não trava o lead no portal errado', async () => {
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([]);
    prismaMock.bitrixConnection.findMany.mockResolvedValue([conn('conn-1')]);
    const { resolveBitrixConnectionForLead } = await import('../connectionResolver.js');
    const resolved = await resolveBitrixConnectionForLead(ORG, LEAD);
    expect(resolved.id).toBe('conn-1');
    expect(prismaMock.bitrixSyncLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: ['success', 'skipped'] } }),
        take: 2,
      }),
    );
  });
});
