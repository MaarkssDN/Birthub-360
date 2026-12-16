import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  notification: {
    create: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
    deleteMany: vi.fn(),
  },
  setting: { findFirst: vi.fn(async () => null), create: vi.fn(), update: vi.fn() },
}));
vi.mock('../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../lib/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

import { NotificationService } from './notification.service.js';

beforeEach(() => vi.clearAllMocks());

describe('NotificationService.create — retry idempotente', () => {
  it('mesma idempotencyKey na mesma organização cria uma vez só', async () => {
    prismaMock.notification.create.mockResolvedValue({ id: 'n1' });
    const svc = new NotificationService();
    const input = { organizationId: 'org-1', title: 'Aviso', idempotencyKey: 'job-42' };
    await expect(svc.create(input)).resolves.toEqual({ id: 'n1' });
    await expect(svc.create(input)).resolves.toEqual({ id: 'n1' });
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
  });

  it('mesma chave em outra organização não vaza nem suprime', async () => {
    prismaMock.notification.create
      .mockResolvedValueOnce({ id: 'n1' })
      .mockResolvedValueOnce({ id: 'n2' });
    const svc = new NotificationService();
    await svc.create({ organizationId: 'org-1', title: 'A', idempotencyKey: 'k' });
    await expect(
      svc.create({ organizationId: 'org-2', title: 'A', idempotencyKey: 'k' }),
    ).resolves.toEqual({ id: 'n2' });
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(2);
  });
});

describe('NotificationService.markRead — idempotente e tenant-scoped', () => {
  it('retry de leitura pessoal já lida retorna sucesso', async () => {
    prismaMock.notification.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.notification.findFirst
      .mockResolvedValueOnce(null) // não é broadcast
      .mockResolvedValueOnce({ id: 'n1' }); // é do próprio usuário, já lida
    const svc = new NotificationService();
    await expect(svc.markRead('org-1', 'n1', 'user-1')).resolves.toBe(true);
    expect(prismaMock.notification.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: 'n1', organizationId: 'org-1', userId: 'user-1' } }),
    );
  });

  it('notificação de outro tenant/usuário continua não encontrada', async () => {
    prismaMock.notification.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.notification.findFirst.mockResolvedValue(null);
    const svc = new NotificationService();
    await expect(svc.markRead('org-2', 'n1', 'user-9')).resolves.toBe(false);
  });

  it('segunda leitura do mesmo broadcast também é sucesso', async () => {
    prismaMock.notification.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.notification.findFirst.mockResolvedValue({ id: 'b1' });
    const svc = new NotificationService();
    await expect(svc.markRead('org-1', 'b1', 'user-1')).resolves.toBe(true);
    await expect(svc.markRead('org-1', 'b1', 'user-1')).resolves.toBe(true);
  });
});

describe('NotificationService.list — somente não-lidas', () => {
  it('exclui broadcasts já lidos na query, antes do limite', async () => {
    prismaMock.setting.findFirst.mockResolvedValue({ value: { b1: '2026-12-15T00:00:00.000Z' } });
    prismaMock.notification.findMany.mockResolvedValue([]);
    const svc = new NotificationService();
    await svc.list('org-1', 'user-1', true);
    const arg = prismaMock.notification.findMany.mock.calls[0][0];
    expect(arg.where.organizationId).toBe('org-1');
    expect(arg.where.readAt).toBeNull();
    expect(arg.where.id).toEqual({ notIn: ['b1'] });
  });
});
