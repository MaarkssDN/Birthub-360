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

describe('NotificationService.markRead — concorrência broadcast', () => {
  it('duas leituras broadcast simultâneas não apagam uma à outra', async () => {
    const store: { value: Record<string, string> } = { value: {} };
    prismaMock.setting.findFirst.mockImplementation(async () =>
      Object.keys(store.value).length ? { id: 's1', value: { ...store.value } } : null,
    );
    prismaMock.setting.create.mockImplementation(async ({ data }: any) => {
      store.value = { ...data.value };
      return { id: 's1' };
    });
    prismaMock.setting.update.mockImplementation(async ({ data }: any) => {
      store.value = { ...data.value };
      return { id: 's1' };
    });
    prismaMock.notification.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.notification.findFirst.mockImplementation(async ({ where }: any) => ({
      id: where.id,
    }));
    const svc = new NotificationService();
    await Promise.all([
      svc.markRead('org-1', 'b1', 'user-1'),
      svc.markRead('org-1', 'b2', 'user-1'),
    ]);
    expect(Object.keys(store.value).sort()).toEqual(['b1', 'b2']);
  });
});

describe('NotificationService — validação e markAllRead em lotes', () => {
  it('create sem título/organização retorna null sem tocar o banco', async () => {
    const svc = new NotificationService();
    await expect(svc.create({ organizationId: 'org-1', title: '  ' })).resolves.toBeNull();
    await expect(svc.create({ organizationId: '', title: 'Aviso' })).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('markAllRead processa broadcasts em lotes até esgotar', async () => {
    prismaMock.setting.findFirst.mockResolvedValue(null);
    prismaMock.notification.updateMany.mockResolvedValue({ count: 2 });
    const total = 2500;
    prismaMock.notification.findMany.mockImplementation(async (arg: any) => {
      if (arg.where.id?.in) return arg.where.id.in.map((id: string) => ({ id })); // poda órfãs
      const seen: string[] = arg.where.id?.notIn ?? [];
      const start = seen.length;
      return Array.from({ length: Math.max(0, Math.min(arg.take, total - start)) }, (_, i) => ({
        id: `b${start + i}`,
      }));
    });
    const svc = new NotificationService();
    await expect(svc.markAllRead('org-1', 'user-1')).resolves.toBe(2 + total);
    expect(prismaMock.notification.findMany.mock.calls.filter((c: any) => c[0].take)).toHaveLength(
      3,
    );
  });
});

describe('NotificationService.list — paginação por cursor', () => {
  it('cursor válido escopa por tenant/visibilidade e pagina após ele', async () => {
    const createdAt = new Date('2026-12-16T10:00:00.000Z');
    prismaMock.setting.findFirst.mockResolvedValue(null);
    prismaMock.notification.findFirst.mockResolvedValue({ id: 'n50', createdAt });
    prismaMock.notification.findMany.mockResolvedValue([]);
    const svc = new NotificationService();
    await svc.list('org-1', 'user-1', false, 'n50');
    expect(prismaMock.notification.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'n50', organizationId: 'org-1', OR: [{ userId: 'user-1' }, { userId: null }] },
      }),
    );
    const arg = prismaMock.notification.findMany.mock.calls[0][0];
    expect(arg.where.AND).toEqual([
      { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: 'n50' } }] },
    ]);
  });

  it('cursor de outro tenant é ignorado, sem vazar nem quebrar', async () => {
    prismaMock.setting.findFirst.mockResolvedValue(null);
    prismaMock.notification.findFirst.mockResolvedValue(null);
    prismaMock.notification.findMany.mockResolvedValue([]);
    const svc = new NotificationService();
    await svc.list('org-1', 'user-1', false, 'alheio');
    const arg = prismaMock.notification.findMany.mock.calls[0][0];
    expect(arg.where.AND).toBeUndefined();
    expect(arg.where.organizationId).toBe('org-1');
  });
});

describe('NotificationService.create — dedup automático sem chave', () => {
  it('disparo idêntico repetido coalesce; conteúdo diferente cria', async () => {
    prismaMock.notification.create
      .mockResolvedValueOnce({ id: 'n1' })
      .mockResolvedValueOnce({ id: 'n2' });
    const svc = new NotificationService();
    const input = { organizationId: 'org-1', title: 'Lead quente', entityId: 'lead-1' };
    await expect(svc.create(input)).resolves.toEqual({ id: 'n1' });
    await expect(svc.create(input)).resolves.toEqual({ id: 'n1' });
    await expect(svc.create({ ...input, body: 'outro contexto' })).resolves.toEqual({ id: 'n2' });
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(2);
  });

  it('mesmo conteúdo para destinatários diferentes não coalesce', async () => {
    prismaMock.notification.create
      .mockResolvedValueOnce({ id: 'n1' })
      .mockResolvedValueOnce({ id: 'n2' });
    const svc = new NotificationService();
    await svc.create({ organizationId: 'org-1', title: 'Aviso', userId: 'u1' });
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', userId: 'u2' }),
    ).resolves.toEqual({ id: 'n2' });
  });

  it('título acima do teto é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'x'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('corpo acima do teto é limitado', async () => {
    prismaMock.notification.create.mockResolvedValueOnce({ id: 'n-body' });
    const svc = new NotificationService();
    await svc.create({ organizationId: 'org-1', title: 'Aviso', body: 'b'.repeat(5000) });
    const data = prismaMock.notification.create.mock.calls.at(-1)?.[0].data as any;
    expect(data.body.length).toBe(2000);
  });

  it('organização acima do teto é descartada sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'o'.repeat(201), title: 'Aviso' }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('título longo é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(svc.create({ organizationId: 'org-1', title: 't'.repeat(300) })).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('corpo muito longo é limitado', async () => {
    const svc = new NotificationService();
    prismaMock.notification.create.mockResolvedValue({ id: 'n1' } as any);
    await svc.create({ organizationId: 'org-1', title: 'ok', body: 'b'.repeat(10000) });
    const call = prismaMock.notification.create.mock.calls.at(-1)?.[0] as any;
    expect(call.data.body.length).toBeLessThanOrEqual(2000);
  });

  it('usuário acima do teto é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', userId: 'u'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('entityId longo é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', entityId: 'x'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('automationId longo é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', automationId: 'x'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('type longo é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', type: 'x'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('entity longa é descartada sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', entity: 'x'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('idempotencyKey longa é descartada sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', idempotencyKey: 'x'.repeat(201) }),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('kind longo é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', kind: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('category acima de 200 é descartada sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', category: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('channel acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', channel: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('priority acima de 200 é descartada sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', priority: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('link acima de 2000 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', link: 'x'.repeat(2001) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('icon acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', icon: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('badge acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', badge: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('image acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', image: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('tag acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', tag: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('dir acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', dir: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('lang acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', lang: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('renotify acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', renotify: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('silent acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', silent: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('vibrate acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', vibrate: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('actions acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', actions: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('data acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', data: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('requireInteraction acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', requireInteraction: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });

  it('timestamp acima de 200 é descartado sem gravar', async () => {
    const svc = new NotificationService();
    await expect(
      svc.create({ organizationId: 'org-1', title: 'Aviso', timestamp: 'x'.repeat(201) } as any),
    ).resolves.toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
  });
});
