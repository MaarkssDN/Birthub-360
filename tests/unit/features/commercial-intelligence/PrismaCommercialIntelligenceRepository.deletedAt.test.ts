import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@prisma/client', () => ({
  LeadFunnel: { Negocio: 'Negocio', Prospecao: 'Prospecao' },
  LeadStatus: {
    Negocios_Ganhos: 'Negocios_Ganhos',
    Negocios_Perdidos: 'Negocios_Perdidos',
    Piloto_Birthub360_Profile_Cancelado: 'Piloto_Birthub360_Profile_Cancelado',
    Piloto_Logistico_Cancelado: 'Piloto_Logistico_Cancelado',
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    lead: { findMany: vi.fn(), groupBy: vi.fn() },
    activity: { count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    timelineEvent: { count: vi.fn(), findMany: vi.fn() },
    leadStageHistory: { findMany: vi.fn() },
    leadFieldChange: { findMany: vi.fn() },
    crmDealItem: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/prisma.js';
import { PrismaCommercialIntelligenceRepository } from '@/features/commercial-intelligence/infra/PrismaCommercialIntelligenceRepository.js';

const repo = new PrismaCommercialIntelligenceRepository();
const ORG = 'org-1';
const p = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  p.lead.findMany.mockResolvedValue([]);
  p.lead.groupBy.mockResolvedValue([]);
  p.activity.count.mockResolvedValue(0);
  p.activity.findMany.mockResolvedValue([]);
  p.activity.groupBy.mockResolvedValue([]);
  p.timelineEvent.count.mockResolvedValue(0);
  p.timelineEvent.findMany.mockResolvedValue([]);
  p.leadStageHistory.findMany.mockResolvedValue([]);
  p.leadFieldChange.findMany.mockResolvedValue([]);
  p.crmDealItem.findMany.mockResolvedValue([]);
});

describe('PrismaCommercialIntelligenceRepository — soft-deleted fora dos relatórios', () => {
  it('findDeals filtra deletedAt: null', async () => {
    await repo.findDeals(ORG);
    expect(p.lead.findMany.mock.calls[0][0].where).toMatchObject({
      organizationId: ORG,
      funnel: 'Negocio',
      deletedAt: null,
    });
  });

  it('históricos filtram lead soft-deleted', async () => {
    await repo.findStageHistory(ORG);
    await repo.findFieldChanges(ORG);
    expect(p.leadStageHistory.findMany.mock.calls[0][0].where.lead).toEqual({
      deletedAt: null,
    });
    expect(p.leadFieldChange.findMany.mock.calls[0][0].where.lead).toEqual({
      deletedAt: null,
    });
  });

  it('reuniões/timeline/primeira atividade excluem soft-deleted', async () => {
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2026-12-16T00:00:00Z');
    await repo.countCompletedMeetings(ORG, from, to);
    await repo.findCompletedMeetingDates(ORG, from, to);
    await repo.countTimelineEventsByType(ORG, 'call', from, to);
    await repo.findFirstCompletedActivityDates(ORG, ['lead-1']);
    expect(p.activity.count.mock.calls[0][0].where.deletedAt).toBeNull();
    expect(p.activity.findMany.mock.calls[0][0].where.deletedAt).toBeNull();
    expect(p.timelineEvent.count.mock.calls[0][0].where.lead.deletedAt).toBeNull();
    expect(p.activity.groupBy.mock.calls[0][0].where.deletedAt).toBeNull();
  });

  it('duplicados e opções de filtro excluem soft-deleted', async () => {
    await repo.countDuplicateCompanyGroupsAmongOpenDeals(ORG);
    await repo.getFilterOptions(ORG);
    expect(p.lead.groupBy.mock.calls[0][0].where.deletedAt).toBeNull();
    for (const call of p.lead.findMany.mock.calls) {
      expect(call[0].where.deletedAt).toBeNull();
    }
    expect(p.crmDealItem.findMany.mock.calls[0][0].where.lead.deletedAt).toBeNull();
  });
});
