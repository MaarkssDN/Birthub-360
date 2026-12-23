// @vitest-environment node
/**
 * FIX-PUSH-MOBILE-20261215 (Agente 84 — Pia): registro de device token por
 * tenant/usuário. Prova: token cifrado em repouso e localizado por hash, dono
 * sempre da autenticação, conflito sem revelar dono, rotação/desregistro
 * escopados ao dono e listagem sem token/hash.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const delegate = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  deleteMany: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { pushDeviceToken: delegate },
}));

import { decryptField } from '../../../../src/lib/crypto/secretFields.js';
import {
  hashPushToken,
  PushDeviceConflictError,
  PushDeviceService,
  PushDeviceValidationError,
} from '../../../../src/features/notifications/push/pushDevice.service.js';

const service = new PushDeviceService();
const TOKEN = 'fcm-token-abcdef-1234567890';
const baseRow = {
  id: 'dev-1',
  organizationId: 'org-1',
  userId: 'user-1',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: new Date('2026-12-15T18:00:00Z'),
  lastSeenAt: new Date('2026-12-15T18:00:00Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  delegate.findUnique.mockResolvedValue(null);
  delegate.count.mockResolvedValue(0);
  delegate.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...baseRow,
    ...data,
  }));
  delegate.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...baseRow,
    ...data,
  }));
  delegate.deleteMany.mockResolvedValue({ count: 1 });
  delegate.updateMany.mockResolvedValue({ count: 1 });
  delegate.findMany.mockResolvedValue([baseRow]);
});

describe('PushDeviceService.register', () => {
  it('grava token cifrado + hash, nunca texto puro, e não devolve token', async () => {
    const summary = await service.register({
      organizationId: 'org-1',
      userId: 'user-1',
      platform: 'android',
      token: TOKEN,
      appVersion: '1.0.0',
    });
    const data = delegate.create.mock.calls[0][0].data;
    expect(data.organizationId).toBe('org-1');
    expect(data.userId).toBe('user-1');
    expect(data.tokenHash).toBe(hashPushToken(TOKEN));
    expect(data.tokenEncrypted).toMatch(/^enc:v1:/);
    expect(data.tokenEncrypted).not.toContain(TOKEN);
    expect(decryptField(data.tokenEncrypted)).toBe(TOKEN);
    expect(JSON.stringify(summary)).not.toContain(TOKEN);
    expect(summary).not.toHaveProperty('tokenHash');
  });

  it('re-registro pelo mesmo dono é idempotente (atualiza lastSeenAt)', async () => {
    delegate.findUnique.mockResolvedValue({ ...baseRow });
    await service.register({
      organizationId: 'org-1',
      userId: 'user-1',
      platform: 'android',
      token: TOKEN,
    });
    expect(delegate.update).toHaveBeenCalledTimes(1);
    expect(delegate.create).not.toHaveBeenCalled();
  });

  it('token de outro usuário/tenant gera conflito genérico sem revelar dono', async () => {
    delegate.findUnique.mockResolvedValue({
      ...baseRow,
      organizationId: 'org-2',
      userId: 'user-2',
    });
    await expect(
      service.register({
        organizationId: 'org-1',
        userId: 'user-1',
        platform: 'ios',
        token: TOKEN,
      }),
    ).rejects.toBeInstanceOf(PushDeviceConflictError);
    expect(delegate.create).not.toHaveBeenCalled();
    expect(delegate.update).not.toHaveBeenCalled();
  });

  it('unique global (RLS oculta linha de outro tenant) também vira conflito genérico', async () => {
    delegate.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(
      service.register({
        organizationId: 'org-1',
        userId: 'user-1',
        platform: 'android',
        token: TOKEN,
      }),
    ).rejects.toBeInstanceOf(PushDeviceConflictError);
  });

  it('rotação remove o token anterior só no escopo do dono', async () => {
    const previous = 'fcm-token-antigo-1234567890';
    await service.register({
      organizationId: 'org-1',
      userId: 'user-1',
      platform: 'android',
      token: TOKEN,
      previousToken: previous,
    });
    expect(delegate.deleteMany).toHaveBeenCalledWith({
      where: {
        tokenHash: hashPushToken(previous),
        organizationId: 'org-1',
        userId: 'user-1',
      },
    });
    // E a poda de retenção (180 dias) também é escopada ao dono.
    expect(delegate.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        organizationId: 'org-1',
        userId: 'user-1',
        lastSeenAt: { lt: expect.any(Date) },
      }),
    });
  });

  it('valida plataforma, token e limite de dispositivos', async () => {
    await expect(
      service.register({
        organizationId: 'org-1',
        userId: 'user-1',
        platform: 'windows' as never,
        token: TOKEN,
      }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
    await expect(
      service.register({
        organizationId: 'org-1',
        userId: 'user-1',
        platform: 'android',
        token: 'curto',
      }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
    delegate.count.mockResolvedValue(10);
    await expect(
      service.register({
        organizationId: 'org-1',
        userId: 'user-1',
        platform: 'android',
        token: TOKEN,
      }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
  });
});

describe('PushDeviceService.unregister/listOwn', () => {
  it('desregistro é escopado a tenant+usuário (logout não apaga token alheio)', async () => {
    delegate.deleteMany.mockResolvedValue({ count: 0 });
    const removed = await service.unregister('org-1', 'user-1', TOKEN);
    expect(removed).toBe(false);
    expect(delegate.deleteMany).toHaveBeenCalledWith({
      where: { tokenHash: hashPushToken(TOKEN), organizationId: 'org-1', userId: 'user-1' },
    });
  });

  it('listagem só do dono e sem token/hash', async () => {
    const items = await service.listOwn('org-1', 'user-1');
    expect(delegate.findMany.mock.calls[0][0].where).toEqual({
      organizationId: 'org-1',
      userId: 'user-1',
      lastSeenAt: { gte: expect.any(Date) },
    });
    expect(items[0]).not.toHaveProperty('tokenEncrypted');
    expect(items[0]).not.toHaveProperty('tokenHash');
  });

  it('token web exige subscription JSON https; android rejeita JSON/lixo', async () => {
    const subscription = JSON.stringify({
      endpoint: 'https://fcm.googleapis.com/wp/abc',
      keys: { p256dh: 'chave-publica', auth: 'segredo-auth' },
    });
    await expect(
      service.register({ organizationId: 'org-1', userId: 'user-1', platform: 'web', token: subscription }),
    ).resolves.toMatchObject({ id: 'dev-1' });
    await expect(
      service.register({ organizationId: 'org-1', userId: 'user-1', platform: 'web', token: 'nao-e-json-1234567890' }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
    await expect(
      service.register({ organizationId: 'org-1', userId: 'user-1', platform: 'android', token: subscription }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
  });

  it('quietHours persiste validado e inválido é rejeitado', async () => {
    const quietHours = { startHour: 22, endHour: 7, utcOffsetMinutes: -180 };
    const summary = await service.register({
      organizationId: 'org-1',
      userId: 'user-1',
      platform: 'android',
      token: TOKEN,
      quietHours,
    });
    expect(summary.quietHours).toEqual(quietHours);
    expect(delegate.create.mock.calls[0][0].data).toMatchObject({
      quietStartHour: 22,
      quietEndHour: 7,
      utcOffsetMinutes: -180,
    });
    await expect(
      service.updatePreferences('org-1', 'user-1', 'dev-1', {
        quietHours: { startHour: 25, endHour: 7, utcOffsetMinutes: -180 },
      }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
    await expect(
      service.updatePreferences('org-1', 'user-1', 'dev-1', { quietHours: null }),
    ).resolves.toBe(true);
  });

  it('disabledKinds valida categorias e persiste', async () => {
    const summary = await service.register({
      organizationId: 'org-1',
      userId: 'user-1',
      platform: 'android',
      token: TOKEN,
      disabledKinds: ['Info', 'Info', 'Warning'],
    });
    expect(summary.disabledKinds).toEqual(['Info', 'Warning']);
    await expect(
      service.updatePreferences('org-1', 'user-1', 'dev-1', { disabledKinds: ['Spam'] }),
    ).rejects.toBeInstanceOf(PushDeviceValidationError);
  });

  it('updatePreferences é escopado ao dono e exige ao menos uma preferência', async () => {
    await expect(
      service.updatePreferences('org-1', 'user-1', 'dev-1', { enabled: false }),
    ).resolves.toBe(true);
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: 'dev-1', organizationId: 'org-1', userId: 'user-1' },
      data: { enabled: false },
    });
    delegate.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.updatePreferences('org-1', 'user-2', 'dev-1', { enabled: true }),
    ).resolves.toBe(false);
    await expect(service.updatePreferences('org-1', 'user-1', 'dev-1', {})).rejects.toBeInstanceOf(
      PushDeviceValidationError,
    );
  });

  it('countOwn conta só dispositivos ativos do dono', async () => {
    delegate.count.mockResolvedValue(2);
    await expect(service.countOwn('org-1', 'user-1')).resolves.toBe(2);
    expect(delegate.count).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-1',
        userId: 'user-1',
        enabled: true,
        lastSeenAt: { gte: expect.any(Date) },
      },
    });
  });
});
