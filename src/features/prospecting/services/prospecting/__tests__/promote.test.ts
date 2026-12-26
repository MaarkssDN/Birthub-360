import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../../../../lib/prisma.js';
import { resolveCompanyIdentity } from '../../companyIdentity.service.js';
import { enrichCompany } from '../../enrichment.service.js';
import { promoteToCrm } from '../promote.js';

vi.mock('../../../../../lib/prisma.js', () => ({
  prisma: {
    company: { create: vi.fn() },
    lead: { findFirst: vi.fn(), create: vi.fn() },
    contact: { create: vi.fn() },
  },
}));
vi.mock('../../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../../lib/queue/bitrixOutbound.queue.js', () => ({
  queueLeadPushToBitrix: vi.fn(),
}));
vi.mock('../../companyIdentity.service.js', () => ({ resolveCompanyIdentity: vi.fn() }));
vi.mock('../../enrichment.service.js', () => ({ enrichCompany: vi.fn() }));

const company = {
  id: 'comp-1',
  organizationId: 'org-1',
  tradeName: 'Exemplo',
  legalName: 'Exemplo LTDA',
  cnpj: null,
  status: 'Ativo',
};

describe('promoteToCrm — limites (FIX-PROSPECCAO-7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveCompanyIdentity).mockResolvedValue({ company } as never);
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.lead.create).mockImplementation((async (args: {
      data: Record<string, unknown>;
    }) => ({
      id: 'lead-1',
      status: 'Lead_Recebido',
      ...args.data,
      company,
      contact: null,
      timeline: [],
    })) as never);
  });

  it('rejeita entrada sem tenant/nome/source', async () => {
    await expect(
      promoteToCrm({ organizationId: ' ', tradeName: 'X', source: 'Apollo' }),
    ).rejects.toThrow('obrigatórios');
    expect(prisma.lead.create).not.toHaveBeenCalled();
  });

  it('ignora enriquecimento que devolve company de outro tenant e fit inválido', async () => {
    vi.mocked(enrichCompany).mockResolvedValue({
      company: { ...company, id: 'comp-outro', organizationId: 'org-2' },
      fit: { score: 999, temperature: 'Quente' },
    } as never);

    const result = await promoteToCrm({
      organizationId: 'org-1',
      tradeName: 'Exemplo',
      source: 'Apollo',
    });

    expect(prisma.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ companyId: 'comp-1', score: null, temperature: 'Morno' }),
      }),
    );
    expect(result.enrichment).toBeNull();
    expect(result.fit).toBeUndefined();
  });

  it('promove sem enriquecimento quando enrichCompany resolve sem company', async () => {
    vi.mocked(enrichCompany).mockResolvedValue(undefined as never);

    const result = await promoteToCrm({
      organizationId: 'org-1',
      tradeName: 'Exemplo',
      source: 'Apollo',
    });

    expect(prisma.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ companyId: 'comp-1', score: null, temperature: 'Morno' }),
      }),
    );
    expect(result.enrichment).toBeNull();
    expect(result.fit).toBeUndefined();
  });

  it('busca lead aberto determinístico e sem deletados', async () => {
    await promoteToCrm({ organizationId: 'org-1', tradeName: 'Exemplo', source: 'Apollo' });
    expect(prisma.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ deletedAt: null, organizationId: 'org-1' }),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
  });
});
