import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    activity: {
      findFirst: vi.fn(async () => ({
        id: 'a1',
        organizationId: 'org-1',
        status: 'PENDING',
        type: 'CALL',
        leadId: null,
      })),
      findFirstOrThrow: vi.fn(async () => ({
        id: 'a1',
        organizationId: 'org-1',
        status: 'PENDING',
        type: 'CALL',
        leadId: null,
      })),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    automation: {
      findFirst: vi.fn(async () => ({ id: 'au1', organizationId: 'org-1' })),
      update: vi.fn(async () => ({ id: 'au1' })),
      delete: vi.fn(async () => ({ id: 'au1' })),
    },
    contact: {
      findFirst: vi.fn(async () => ({ id: 'c1', organizationId: 'org-1' })),
      update: vi.fn(async () => ({ id: 'c1' })),
      delete: vi.fn(async () => ({ id: 'c1' })),
    },
    timelineEvent: { create: vi.fn(async () => ({})) },
  },
}));

import { prisma } from '@/lib/prisma';
import { PrismaActivityRepository } from '@/features/activities/infra/PrismaActivityRepository';
import { PrismaAutomationRepository } from '@/features/automations/infra/PrismaAutomationRepository';
import { PrismaContactRepository } from '@/features/contacts/infra/PrismaContactRepository';

const m = (x: unknown) => x as Record<string, ReturnType<typeof vi.fn>>;

describe('escrita tenant-scoped (3ª frente backend/contratos)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('activity update/delete amarrados a tenant+não-deletado, sem id/org do payload', async () => {
    const repo = new PrismaActivityRepository();
    await repo.updateWithTimeline('org-1', 'a1', {
      id: 'x',
      organizationId: 'org-2',
      observations: 'T',
    } as never);
    expect(m(prisma.activity).updateMany).toHaveBeenCalledWith({
      where: { id: 'a1', organizationId: 'org-1', deletedAt: null },
      data: { observations: 'T' },
    });
    await repo.delete('org-1', 'a1');
    expect(m(prisma.activity).updateMany).toHaveBeenLastCalledWith({
      where: { id: 'a1', organizationId: 'org-1', deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });
  });

  it('automation/contact update/delete amarrados ao tenant', async () => {
    await new PrismaAutomationRepository().update('org-1', 'au1', { name: 'N' } as never);
    await new PrismaAutomationRepository().delete('org-1', 'au1');
    expect(m(prisma.automation).update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'au1', organizationId: 'org-1' } }),
    );
    expect(m(prisma.automation).delete).toHaveBeenCalledWith({
      where: { id: 'au1', organizationId: 'org-1' },
    });

    await new PrismaContactRepository().update('org-1', 'c1', {
      id: 'x',
      organizationId: 'org-2',
      name: 'N',
    } as never);
    await new PrismaContactRepository().delete('org-1', 'c1');
    expect(m(prisma.contact).update).toHaveBeenCalledWith({
      where: { id: 'c1', organizationId: 'org-1' },
      data: expect.objectContaining({ name: 'N', id: undefined, organizationId: undefined }),
    });
    expect(m(prisma.contact).delete).toHaveBeenCalledWith({
      where: { id: 'c1', organizationId: 'org-1' },
    });
  });
});
