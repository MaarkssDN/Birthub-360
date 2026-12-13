import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../async-context.js';

/**
 * R1 Pietro 11: worker de digest varria NotificationPreference cross-tenant sem
 * contexto — sob FORCE ROW LEVEL SECURITY isso devolve 0 linhas em silêncio.
 * A prova aqui é o contexto vigente em cada query: descoberta de organizações
 * com bypassRls e leitura de preferências/digest dentro do tenant da org.
 */
const contextos: { op: string; tenantId?: string; bypassRls?: boolean }[] = [];

const prismaMock = {
  organization: {
    findMany: vi.fn(async () => {
      const store = requestContext.getStore();
      contextos.push({ op: 'organization.findMany', tenantId: store?.tenantId, bypassRls: store?.bypassRls });
      return [{ id: 'org1' }, { id: 'org2' }];
    }),
  },
  notificationPreference: {
    findMany: vi.fn(async (args: { where: { organizationId: string } }) => {
      const store = requestContext.getStore();
      contextos.push({
        op: `preference.findMany:${args.where.organizationId}`,
        tenantId: store?.tenantId,
        bypassRls: store?.bypassRls,
      });
      return [{ organizationId: args.where.organizationId, userId: `u-${args.where.organizationId}` }];
    }),
  },
  user: { findUnique: vi.fn(async () => ({ email: 'u@exemplo.com' })) },
};

const runDigestForUser = vi.fn(async (input: { organizationId: string }) => {
  const store = requestContext.getStore();
  contextos.push({
    op: `runDigest:${input.organizationId}`,
    tenantId: store?.tenantId,
    bypassRls: store?.bypassRls,
  });
  return { status: 'enviado' as const, total: 1 };
});

vi.mock('../../prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../email/mailer.js', () => ({ sendEmail: vi.fn() }));
vi.mock('../../../features/notifications/digest/digest.service.js', () => ({ runDigestForUser }));
const pruneReadNotifications = vi.fn(async () => 0);
vi.mock('../../../features/notifications/notification.service.js', () => ({
  notificationService: { pruneReadNotifications },
}));
vi.mock('../../../shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: vi.fn(async () => ({ blocked: false })),
}));
vi.mock('../redis.js', () => ({ connection: {}, queuesEnabled: false }));

const { runNotificationDigestScan } = await import('../notificationDigest.worker.js');

beforeEach(() => {
  contextos.length = 0;
  vi.clearAllMocks();
});

describe('notificationDigest worker — contexto RLS por tenant (R1 Pietro)', () => {
  it('descobre orgs com bypass e processa cada org dentro do próprio tenant', async () => {
    const enviados = await runNotificationDigestScan();
    expect(enviados).toBe(2);
    expect(contextos).toEqual([
      { op: 'organization.findMany', tenantId: undefined, bypassRls: true },
      { op: 'preference.findMany:org1', tenantId: 'org1', bypassRls: undefined },
      { op: 'runDigest:org1', tenantId: 'org1', bypassRls: undefined },
      { op: 'preference.findMany:org2', tenantId: 'org2', bypassRls: undefined },
      { op: 'runDigest:org2', tenantId: 'org2', bypassRls: undefined },
    ]);
  });

  it('consulta de preferências é escopada por organizationId (nunca cross-tenant)', async () => {
    await runNotificationDigestScan();
    for (const call of prismaMock.notificationPreference.findMany.mock.calls) {
      expect(call[0].where.organizationId).toBeTruthy();
    }
    expect(prismaMock.notificationPreference.findMany).toHaveBeenCalledTimes(2);
    expect(pruneReadNotifications).toHaveBeenCalledTimes(2);
  });
});
