import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWithContext } from '../../../../lib/context.js';

/** FIX-LEADS-TENANT-7: Note do Office Suite não grava em lead/empresa de outro tenant. */
const prismaMock = {
  lead: { findFirst: vi.fn() },
  company: { findFirst: vi.fn() },
  note: { create: vi.fn() },
  googleWorkspaceConnection: { findFirst: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../knowledge/ingestion.service.js', () => ({
  IngestionService: class {
    async ingestText() {
      return { id: 'doc-1' };
    }
  },
}));

const { universalOfficeDocsTool } = await import('../universalOfficeDocsTool.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('universal_office_suite — tenant', () => {
  it('lead estrangeiro/soft-deletado: erro e nenhuma Note', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null);

    const raw = await runWithContext({ organizationId: 'org-1', userId: 'user-1' }, () =>
      universalOfficeDocsTool.invoke({
        docType: 'word_or_gdoc',
        title: 'Proposta',
        leadId: 'lead-estrangeiro',
        syncCloud: 'none',
      }),
    );

    expect(JSON.parse(String(raw)).error).toContain('Lead não encontrado');
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-estrangeiro', organizationId: 'org-1', deletedAt: null },
      select: { id: true },
    });
    expect(prismaMock.note.create).not.toHaveBeenCalled();
  });

  it('empresa estrangeira: erro e nenhuma Note', async () => {
    prismaMock.company.findFirst.mockResolvedValue(null);

    const raw = await runWithContext({ organizationId: 'org-1', userId: 'user-1' }, () =>
      universalOfficeDocsTool.invoke({
        docType: 'word_or_gdoc',
        title: 'Proposta',
        companyId: 'company-estrangeira',
        syncCloud: 'none',
      }),
    );

    expect(JSON.parse(String(raw)).error).toContain('Empresa não encontrada');
    expect(prismaMock.note.create).not.toHaveBeenCalled();
  });
});
