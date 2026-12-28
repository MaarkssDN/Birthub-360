import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    prompt: {
      findFirst: vi.fn(async () => ({ id: 'p1', organizationId: 'org-1' })),
      update: vi.fn(async () => ({ id: 'p1', organizationId: 'org-1', name: 'N', category: 'c', content: '', variables: {}, createdAt: new Date(), updatedAt: new Date() })),
    },
    cadenceSequence: { update: vi.fn(async () => ({ id: 's1' })) },
    crmDocumentSignatureRequest: { update: vi.fn(async () => ({})) },
  },
}));
vi.mock('@/lib/async-context', () => ({
  requestContext: { run: (_ctx: unknown, fn: () => unknown) => fn() },
}));
vi.mock('@/lib/eventsBus', () => ({ broadcastEvent: vi.fn() }));

import { prisma } from '@/lib/prisma';
import { PrismaPromptRepository } from '@/features/intelligence/infra/PrismaPromptRepository';
import { PrismaCadenceSequenceRepository } from '@/features/cadence/infra/PrismaCadenceSequenceRepository';
import { prismaSignatureRequestRepository } from '@/features/cadence/infra/PrismaSignatureRequestRepository';

const m = (x: unknown) => x as Record<string, ReturnType<typeof vi.fn>>;

describe('escrita tenant-scoped (4ª frente)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('prompt update amarrado ao tenant', async () => {
    await new PrismaPromptRepository().update('org-1', 'p1', { name: 'N' } as never);
    expect(m(prisma.prompt).update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'p1', organizationId: 'org-1' } }));
  });

  it('cadence setActive amarrado a tenant+não-deletado', async () => {
    await new PrismaCadenceSequenceRepository().setActive('org-1', 's1', false);
    expect(m(prisma.cadenceSequence).update).toHaveBeenCalledWith({
      where: { id: 's1', organizationId: 'org-1', deletedAt: null },
      data: { active: false },
    });
  });

  it('signature updateStatus amarrado ao tenant resolvido pelo lookup', async () => {
    await prismaSignatureRequestRepository.updateStatus({ id: 'r1', organizationId: 'org-1', status: 'signed' } as never);
    expect(m(prisma.crmDocumentSignatureRequest).update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1', organizationId: 'org-1' } }),
    );
  });
});
