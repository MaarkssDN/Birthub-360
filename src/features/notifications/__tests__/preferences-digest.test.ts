import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = {
  notification: { create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  notificationPreference: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  setting: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
};
const notifyNotification = vi.fn();

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('../sse.service.js', () => ({ sseService: { notifyNotification } }));

const { notificationService } = await import('../notification.service.js');
const { resolvePreference, defaultPreference, isInQuietHours, upsertPreference } = await import(
  '../preferences/preference.service.js'
);
const { buildDigest, digestWindowKey, runDigestForUser } = await import(
  '../digest/digest.service.js'
);

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.notificationPreference.findMany.mockResolvedValue([]);
  prismaMock.setting.findFirst.mockResolvedValue(null);
  prismaMock.setting.create.mockResolvedValue({});
  prismaMock.notification.create.mockResolvedValue({ id: 'n1' });
  prismaMock.notification.findMany.mockResolvedValue([]);
});

describe('preferências (lote Novu descartado)', () => {
  it('padrão sem registro: in-app ligado/imediato, e-mail e push desligados', () => {
    expect(defaultPreference('in_app')).toMatchObject({ enabled: true, digest: 'imediato' });
    expect(defaultPreference('email').enabled).toBe(false);
    expect(defaultPreference('push').enabled).toBe(false);
  });

  it('registro específico de kind prevalece sobre o geral do canal', () => {
    const rows = [
      { ...defaultPreference('in_app'), enabled: true },
      { ...defaultPreference('in_app'), kind: 'Erro' as const, enabled: false },
    ];
    expect(resolvePreference(rows, 'in_app', 'Erro').enabled).toBe(false);
    expect(resolvePreference(rows, 'in_app', 'Info').enabled).toBe(true);
  });

  it('horário de silêncio cruzando meia-noite', () => {
    const pref = { quietHoursStart: '22:00', quietHoursEnd: '07:00', timezone: 'America/Sao_Paulo' };
    // 02:30 UTC = 23:30 em São Paulo; 15:00 UTC = 12:00 em São Paulo.
    expect(isInQuietHours(pref, new Date('2026-12-13T02:30:00Z'))).toBe(true);
    expect(isInQuietHours(pref, new Date('2026-12-13T15:00:00Z'))).toBe(false);
  });

  it('create com in-app desligado não grava nem emite realtime', async () => {
    prismaMock.notificationPreference.findMany.mockResolvedValue([
      { ...defaultPreference('in_app'), enabled: false },
    ]);
    const result = await notificationService.create({
      organizationId: 'org1',
      userId: 'u1',
      title: 'Oi',
    });
    expect(result).toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
    expect(notifyNotification).not.toHaveBeenCalled();
  });

  it('create padrão grava e publica realtime sem título no payload', async () => {
    const result = await notificationService.create({
      organizationId: 'org1',
      userId: 'u1',
      title: 'Lead novo',
      kind: 'Sucesso',
    });
    expect(result).toEqual({ id: 'n1' });
    expect(notifyNotification).toHaveBeenCalledWith({
      organizationId: 'org1',
      userId: 'u1',
      notificationId: 'n1',
      kind: 'Sucesso',
    });
  });

  it('broadcast ignora preferência individual', async () => {
    const result = await notificationService.create({
      organizationId: 'org1',
      userId: null,
      title: 'Aviso geral',
    });
    expect(result).toEqual({ id: 'n1' });
    expect(prismaMock.notificationPreference.findMany).not.toHaveBeenCalled();
  });
});

describe('ressalvas Pietro (schema/preferências)', () => {
  it('quiet hours respeita timezone IANA da preferência', () => {
    const pref = { quietHoursStart: '22:00', quietHoursEnd: '07:00', timezone: 'America/Sao_Paulo' };
    // 02:30 UTC = 23:30 em São Paulo (UTC-3): dentro do silêncio.
    expect(isInQuietHours(pref, new Date('2026-12-13T02:30:00Z'))).toBe(true);
    // Mesmo instante em UTC estaria fora se ignorasse o fuso.
    expect(isInQuietHours({ ...pref, timezone: 'UTC' }, new Date('2026-12-13T02:30:00Z'))).toBe(true);
    expect(isInQuietHours(pref, new Date('2026-12-13T15:00:00Z'))).toBe(false);
  });

  it('corrida P2002 no upsert relê o vencedor e atualiza', async () => {
    prismaMock.notificationPreference.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'winner' });
    prismaMock.notificationPreference.create.mockRejectedValueOnce(
      Object.assign(new Error('unique'), { code: 'P2002' }),
    );
    prismaMock.notificationPreference.update.mockResolvedValue({ id: 'winner', enabled: false });
    const result = await upsertPreference('org1', 'u1', {
      channel: 'email',
      enabled: false,
      digest: 'diario',
    });
    expect(result).toMatchObject({ id: 'winner' });
    expect(prismaMock.notificationPreference.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'winner' } }),
    );
  });

  it('retenção expurga só lidas antigas, escopado por organização', async () => {
    prismaMock.notification.deleteMany.mockResolvedValue({ count: 3 });
    const now = new Date('2026-12-13T00:00:00Z');
    const count = await notificationService.pruneReadNotifications('org1', 180, now);
    expect(count).toBe(3);
    const where = prismaMock.notification.deleteMany.mock.calls[0][0].where;
    expect(where.organizationId).toBe('org1');
    expect(where.readAt.not).toBeNull();
    expect(where.readAt.lt.getTime()).toBe(now.getTime() - 180 * 24 * 60 * 60 * 1000);
  });
});

describe('paginação do inbox', () => {
  it('limit/offset vão ao findMany com clamp 1–100 e offset >= 0', async () => {
    prismaMock.notification.findMany.mockResolvedValue([]);
    prismaMock.setting.findFirst.mockResolvedValue(null);
    await notificationService.list('org1', 'u1', false, { limit: 500, offset: -3 });
    const args = prismaMock.notification.findMany.mock.calls.at(-1)[0];
    expect(args.take).toBe(100);
    expect(args.skip).toBe(0);
    await notificationService.list('org1', 'u1', false, { limit: 10, offset: 20 });
    const args2 = prismaMock.notification.findMany.mock.calls.at(-1)[0];
    expect(args2.take).toBe(10);
    expect(args2.skip).toBe(20);
    await notificationService.list('org1', 'u1', false, { kind: 'Erro' });
    expect(prismaMock.notification.findMany.mock.calls.at(-1)[0].where.kind).toBe('Erro');
    await notificationService.list('org1', 'u1', false, { kind: 'invalido' });
    expect(prismaMock.notification.findMany.mock.calls.at(-1)[0].where.kind).toBeUndefined();
    await notificationService.list('org1', 'u1', false, { q: '  fatura ' });
    const whereQ = prismaMock.notification.findMany.mock.calls.at(-1)[0].where;
    expect(whereQ.OR[0].title.contains).toBe('fatura');
  });
});

describe('digest', () => {
  it('resumo conta por kind e sanitiza PII dos títulos, sem corpo', () => {
    const summary = buildDigest([
      { kind: 'Info', title: 'Contato maria@exemplo.com respondeu', createdAt: new Date() },
      { kind: 'Erro', title: 'Falha no sync', createdAt: new Date() },
    ]);
    expect(summary.total).toBe(2);
    expect(summary.porKind).toEqual({ Info: 1, Erro: 1 });
    expect(summary.texto).not.toContain('maria@exemplo.com');
  });

  it('chave de janela diária/semanal e nula para imediato/desligado', () => {
    const now = new Date(2026, 11, 13, 9, 0);
    expect(digestWindowKey('diario', now)).toBe('d-2026-12-13');
    expect(digestWindowKey('semanal', now)).toMatch(/^s-2026-\d+$/);
    expect(digestWindowKey('imediato', now)).toBeNull();
    expect(digestWindowKey('desligado', now)).toBeNull();
  });

  it('opt-out externo prevalece sobre preferência ligada', async () => {
    prismaMock.notificationPreference.findMany.mockResolvedValue([
      { ...defaultPreference('email'), enabled: true, digest: 'diario' as const },
    ]);
    const sender = vi.fn();
    const result = await runDigestForUser({
      organizationId: 'org1',
      userId: 'u1',
      channel: 'email',
      sender,
      isChannelOptedOut: async () => true,
    });
    expect(result.status).toBe('bloqueado');
    expect(sender).not.toHaveBeenCalled();
  });

  it('envia uma vez por janela e registra idempotência; segunda vez não reenvia', async () => {
    prismaMock.notificationPreference.findMany.mockResolvedValue([
      { ...defaultPreference('email'), enabled: true, digest: 'diario' as const },
    ]);
    prismaMock.notification.findMany.mockResolvedValue([
      { kind: 'Info', title: 'Lead novo', createdAt: new Date() },
    ]);
    const sender = vi.fn().mockResolvedValue(undefined);
    const first = await runDigestForUser({
      organizationId: 'org1',
      userId: 'u1',
      channel: 'email',
      sender,
    });
    expect(first).toEqual({ status: 'enviado', total: 1 });
    expect(sender).toHaveBeenCalledTimes(1);
    expect(prismaMock.setting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ key: expect.stringContaining('notifications.digest.sent:email:d-') }),
      }),
    );

    prismaMock.setting.findFirst.mockResolvedValue({ id: 's1', value: {} });
    const second = await runDigestForUser({
      organizationId: 'org1',
      userId: 'u1',
      channel: 'email',
      sender,
    });
    expect(second.status).toBe('ja-enviado');
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it('sem opt-in de e-mail o digest fica desligado', async () => {
    const sender = vi.fn();
    const result = await runDigestForUser({
      organizationId: 'org1',
      userId: 'u1',
      channel: 'email',
      sender,
    });
    expect(result.status).toBe('desligado');
    expect(sender).not.toHaveBeenCalled();
  });
});
