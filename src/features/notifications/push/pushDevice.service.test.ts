import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, deleteMany } = vi.hoisted(() => ({ findMany: vi.fn(), deleteMany: vi.fn() }));
vi.mock('../../../lib/prisma.js', () => ({
  prisma: { pushDeviceToken: { findMany, deleteMany } },
}));
vi.mock('../../../lib/crypto/secretFields.js', () => ({
  encryptField: (value: string) => `enc:${value}`,
  decryptField: (value: string) => {
    if (!value.startsWith('enc:')) throw new Error('ilegível');
    return value.slice(4);
  },
}));
vi.mock('../../../lib/logger.js', () => ({ logger: { warn: vi.fn() } }));

import { PushDeviceService } from './pushDevice.service.js';

describe('PushDeviceService.resolveTokensForDispatch/pruneDevice (OP-005)', () => {
  const service = new PushDeviceService();

  beforeEach(() => {
    findMany.mockReset();
    deleteMany.mockReset();
  });

  it('sem deviceIds devolve vazio sem consultar o banco', async () => {
    await expect(service.resolveTokensForDispatch('org-1', 'user-1', [])).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('resolve token decifrado escopado ao dono e isola registro ilegível', async () => {
    findMany.mockResolvedValue([
      { id: 'dev-1', platform: 'android', tokenEncrypted: 'enc:token-real' },
      { id: 'dev-2', platform: 'android', tokenEncrypted: 'lixo' },
    ]);
    await expect(
      service.resolveTokensForDispatch('org-1', 'user-1', ['dev-1', 'dev-2']),
    ).resolves.toEqual([{ deviceId: 'dev-1', platform: 'android', token: 'token-real' }]);
    const where = findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      id: { in: ['dev-1', 'dev-2'] },
      organizationId: 'org-1',
      userId: 'user-1',
      enabled: true,
    });
  });

  it('pruneDevice só apaga escopado ao dono e devolve se apagou', async () => {
    deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await expect(service.pruneDevice('org-1', 'user-1', 'dev-1')).resolves.toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id: 'dev-1', organizationId: 'org-1', userId: 'user-1' },
    });
    await expect(service.pruneDevice('org-1', 'user-1', 'dev-x')).resolves.toBe(false);
  });
});
