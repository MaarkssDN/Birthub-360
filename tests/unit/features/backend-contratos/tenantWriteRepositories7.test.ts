import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: { user: { update: vi.fn(async () => ({ id: 'u1', organizationId: 'org-1', name: 'N', email: 'n@x.com', role: 'ADMIN', createdAt: new Date(), updatedAt: new Date() })) } },
}));
vi.mock('@/features/intelligence/services/aiPendingAction.service', () => ({
  executeAndRecord: vi.fn(async () => ({ sent: true })),
}));

import { prisma } from '@/lib/prisma';
import { PrismaTeamRepository } from '@/features/team/infrastructure/PrismaTeamRepository';
import { approvePendingAction, discardPendingAction, recordActionOutcome } from '@/features/intelligence/services/pending-actions.service';

const m = (x: unknown) => x as Record<string, ReturnType<typeof vi.fn>>;

function fakeDb(action: Record<string, unknown>) {
  return {
    aIPendingAction: {
      findFirst: vi.fn(async () => action),
      update: vi.fn(async () => ({ ...action, approved: true })),
    },
  };
}

describe('tenant+estado na escrita (7ª frente)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('updateRole não cruza tenant', async () => {
    await new PrismaTeamRepository().updateRole('u1', 'org-1', 'ADMIN' as never);
    expect(m(prisma.user).update).toHaveBeenCalledWith({ where: { id: 'u1', organizationId: 'org-1' }, data: { role: 'ADMIN' } });
  });

  it('pending actions: aprovar/descartar/outcome amarrados a tenant+estado', async () => {
    const db1 = fakeDb({ id: 'a1', organizationId: 'org-1', approved: false, discardedAt: null });
    await approvePendingAction(db1 as never, 'org-1', 'a1', 'actor');
    expect(db1.aIPendingAction.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'a1', organizationId: 'org-1', approved: false, discardedAt: null },
    }));

    const db2 = fakeDb({ id: 'a1', organizationId: 'org-1', approved: false, discardedAt: null });
    await discardPendingAction(db2 as never, 'org-1', 'a1', 'actor');
    expect(db2.aIPendingAction.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'a1', organizationId: 'org-1', approved: false, discardedAt: null },
    }));

    const db3 = fakeDb({ id: 'a1', organizationId: 'org-1', executed: true, outcomeStatus: 'UNMEASURED' });
    await recordActionOutcome(db3 as never, 'org-1', 'a1', 'actor', { status: 'POSITIVE' });
    expect(db3.aIPendingAction.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'a1', organizationId: 'org-1', executed: true, outcomeStatus: 'UNMEASURED' },
    }));
  });
});
