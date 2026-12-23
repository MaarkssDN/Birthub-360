import { describe, expect, it, vi } from 'vitest';
import {
  type LeadTimelineEvent,
  LeadTimelineService,
} from '../timeline.service.js';

function event(overrides: Partial<LeadTimelineEvent> = {}): LeadTimelineEvent {
  return {
    id: 'evt-1',
    tenantId: 'tenant-1',
    leadId: 'lead-1',
    type: 'NOTE',
    summary: 'Contato',
    createdAt: new Date('2026-12-16T00:00:00Z'),
    ...overrides,
  };
}

function makeService(rows: LeadTimelineEvent[]) {
  const repo = { findManyByCursor: vi.fn().mockResolvedValue(rows) };
  return { service: new LeadTimelineService(repo), repo };
}

describe('[40 · Ravi] LeadTimelineService — verdade da timeline', () => {
  it('pagina com IDs normalizados e cursor do último item', async () => {
    const { service, repo } = makeService([event(), event({ id: 'evt-2' })]);
    const page = await service.getLeadTimelinePage({
      tenantId: ' tenant-1 ',
      leadId: ' lead-1 ',
      limit: 1,
    });
    expect(repo.findManyByCursor).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      leadId: 'lead-1',
      take: 2,
      cursorId: undefined,
    });
    expect(page).toMatchObject({ hasMore: true, nextCursor: 'evt-1', pageSize: 1 });
  });

  it.each([0, 101, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejeita limit inválido (%s) sem consultar',
    async (limit) => {
      const { service, repo } = makeService([]);
      await expect(
        service.getLeadTimelinePage({ tenantId: 'tenant-1', leadId: 'lead-1', limit }),
      ).rejects.toThrow(/limit/);
      expect(repo.findManyByCursor).not.toHaveBeenCalled();
    },
  );

  it('FIX-CRM-RECEITA-12: id/cursor fullwidth ou invisível casa a forma limpa; só-invisível rejeita', async () => {
    const { service, repo } = makeService([event()]);
    await service.getLeadTimelinePage({
      tenantId: 'ｔｅｎａｎｔ-１',
      leadId: 'lead\u200b-1',
      cursor: 'ｅｖｔ-０',
    });
    expect(repo.findManyByCursor).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      leadId: 'lead-1',
      take: 21,
      cursorId: 'evt-0',
    });
    await expect(
      makeService([]).service.getLeadTimelinePage({
        tenantId: '\u200b\ufeff',
        leadId: 'lead-1',
      }),
    ).rejects.toThrow(/tenantId/);
    await expect(
      makeService([]).service.getLeadTimelinePage({
        tenantId: 'tenant-1',
        leadId: 'lead-1',
        cursor: '\u200b\ufeff',
      }),
    ).rejects.toThrow(/cursor/);
  });

  it('rejeita cursor vazio e evento de outro tenant/lead ou duplicado', async () => {
    await expect(
      makeService([]).service.getLeadTimelinePage({
        tenantId: 'tenant-1',
        leadId: 'lead-1',
        cursor: ' ',
      }),
    ).rejects.toThrow(/cursor/);
    await expect(
      makeService([event({ tenantId: 'tenant-2' })]).service.getLeadTimelinePage({
        tenantId: 'tenant-1',
        leadId: 'lead-1',
      }),
    ).rejects.toThrow(/outro tenant/);
    await expect(
      makeService([event(), event()]).service.getLeadTimelinePage({
        tenantId: 'tenant-1',
        leadId: 'lead-1',
      }),
    ).rejects.toThrow(/duplicado/);
  });
});
