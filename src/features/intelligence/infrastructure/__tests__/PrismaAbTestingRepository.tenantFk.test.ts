import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Resíduo da FIX-AUTORIZACAO-3-20261215: `recordPromptUsage` gravava Note só
 * com `leadId` (FK simples, contrato sem tenant). Agora o contrato carrega
 * `organizationId` e o repositório confere o lead antes de gravar; leitura de
 * variantes/conversões também é escopada por organização.
 */
const m = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  leadCount: vi.fn(),
  noteCreate: vi.fn(),
  noteFindMany: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst, count: m.leadCount },
    note: { create: m.noteCreate, findMany: m.noteFindMany },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { PrismaAbTestingRepository } from '../PrismaAbTestingRepository.js';

const repo = new PrismaAbTestingRepository();

beforeEach(() => {
  vi.clearAllMocks();
  m.noteCreate.mockResolvedValue({ id: 'note-1' });
});

describe('PrismaAbTestingRepository — guarda de FK por tenant', () => {
  it('lead de outro tenant: não grava Note', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    await repo.recordPromptUsage({
      organizationId: 'org-a',
      leadId: 'lead-de-outro-tenant',
      promptVariant: 'A',
      promptName: 'cold-email',
    });
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('lead do próprio tenant: grava Note', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    await repo.recordPromptUsage({
      organizationId: 'org-a',
      leadId: 'lead-1',
      promptVariant: 'B',
      promptName: 'cold-email',
    });
    expect(m.noteCreate).toHaveBeenCalledTimes(1);
  });

  it('findLeadIdsForVariant e countConvertedLeads escopam por organização', async () => {
    m.noteFindMany.mockResolvedValue([{ leadId: 'lead-1' }]);
    m.leadCount.mockResolvedValue(1);

    await expect(repo.findLeadIdsForVariant('org-a', 'A', 'cold-email')).resolves.toEqual([
      'lead-1',
    ]);
    expect(m.noteFindMany.mock.calls[0][0].where.lead).toEqual({ organizationId: 'org-a' });

    await expect(repo.countConvertedLeads('org-a', ['lead-1'])).resolves.toBe(1);
    expect(m.leadCount.mock.calls[0][0].where.organizationId).toBe('org-a');
  });
});
