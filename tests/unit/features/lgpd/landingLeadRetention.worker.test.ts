import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockOrgFindMany = vi.fn();
const mockLeadFindMany = vi.fn();
const mockLeadFindFirst = vi.fn();
const mockContactFindFirst = vi.fn();
const mockEraseDataSubject = vi.fn();
const mockRecordDeadLetter = vi.fn();
const mockUpsertJobScheduler = vi.fn();

vi.mock('@/lib/prisma.js', () => ({
  prisma: {
    organization: {
      findMany: (...args: unknown[]) => mockOrgFindMany(...args),
    },
    lead: {
      findMany: (...args: unknown[]) => mockLeadFindMany(...args),
      findFirst: (...args: unknown[]) => mockLeadFindFirst(...args),
    },
    contact: {
      findFirst: (...args: unknown[]) => mockContactFindFirst(...args),
    },
  },
}));

vi.mock('@/shared/services/dataSubjectErasure.service.js', () => ({
  ANONYMIZED_CONTACT_NAME: '[TITULAR ANONIMIZADO - LGPD]',
  eraseDataSubject: (...args: unknown[]) => mockEraseDataSubject(...args),
}));

vi.mock('@/lib/queue/deadLetter.js', () => ({
  isFinalAttempt: (made: number, max?: number) => made >= (max ?? 1),
  recordDeadLetter: (...args: unknown[]) => mockRecordDeadLetter(...args),
}));

vi.mock('@/lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
}));

vi.mock('@/lib/queue/redis.js', () => ({
  connection: {},
}));

const workerHandlers: Record<string, (...args: any[]) => void> = {};
let capturedProcessor: ((job: unknown) => Promise<unknown>) | null = null;

vi.mock('bullmq', () => ({
  Worker: class MockWorker {
    constructor(_name: string, processor: (job: unknown) => Promise<unknown>) {
      capturedProcessor = processor;
    }
    on(event: string, cb: (...args: any[]) => void) {
      workerHandlers[event] = cb;
      return this;
    }
  },
  Queue: class MockQueue {
    upsertJobScheduler(...args: unknown[]) {
      return mockUpsertJobScheduler(...args);
    }
  },
}));

const { requestContext } = await import('@/lib/async-context.js');
const {
  createLandingLeadRetentionWorker,
  runLandingLeadRetentionSweep,
  scheduleLandingLeadRetentionJob,
} = await import('@/features/lgpd/jobs/landingLeadRetention.worker.js');

describe('landingLeadRetention.worker', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockOrgFindMany.mockResolvedValue([{ id: 'org-1' }]);
  });

  it('anonimiza leads elegíveis e pula contatos ausentes, já anonimizados ou com outro lead ativo', async () => {
    mockLeadFindMany.mockResolvedValue([
      { id: 'l-no-contact', contactId: null },
      { id: 'l-missing', contactId: 'c-missing' },
      { id: 'l-already-anon', contactId: 'c-anon' },
      { id: 'l-active-other', contactId: 'c-active' },
      { id: 'l-eligible', contactId: 'c-eligible' },
    ]);

    mockContactFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'c-anon', name: '[TITULAR ANONIMIZADO - LGPD]' })
      .mockResolvedValueOnce({ id: 'c-active', name: 'Maria' })
      .mockResolvedValueOnce({ id: 'c-eligible', name: 'João' });

    mockLeadFindFirst
      .mockResolvedValueOnce({ id: 'other-active-lead' })
      .mockResolvedValueOnce(null);

    mockEraseDataSubject.mockResolvedValue({});

    const res = await runLandingLeadRetentionSweep();
    expect(res).toEqual({ anonymizedCount: 1, failedOrganizations: 0 });
    expect(mockEraseDataSubject).toHaveBeenCalledTimes(1);
    expect(mockEraseDataSubject).toHaveBeenCalledWith({
      organizationId: 'org-1',
      contactId: 'c-eligible',
    });
  });

  it('lê Lead só no escopo de cada tenant, nunca sob bypass; bypass apenas para listar Organization', async () => {
    const storesOnOrgList: unknown[] = [];
    mockOrgFindMany.mockImplementation(async () => {
      storesOnOrgList.push({ ...requestContext.getStore() });
      return [{ id: 'org-a' }, { id: 'org-b' }];
    });

    // Simula a RLS: cada tenant só enxerga os próprios leads.
    const leadsByTenant: Record<string, unknown[]> = {
      'org-a': [{ id: 'l-a', contactId: 'c-a' }],
      'org-b': [{ id: 'l-b', contactId: 'c-b' }],
    };
    const leadReads: Array<{ store: unknown; where: any }> = [];
    mockLeadFindMany.mockImplementation(async (args: { where: unknown }) => {
      const store = requestContext.getStore();
      leadReads.push({ store: { ...store }, where: args.where });
      return store?.bypassRls ? [] : (leadsByTenant[store?.tenantId ?? ''] ?? []);
    });
    const contactReads: unknown[] = [];
    mockContactFindFirst.mockImplementation(async (args: { where: { id: string } }) => {
      contactReads.push({ tenantId: requestContext.getStore()?.tenantId, id: args.where.id });
      return { id: args.where.id, name: 'Titular' };
    });
    const activeChecks: unknown[] = [];
    mockLeadFindFirst.mockImplementation(async () => {
      activeChecks.push({ ...requestContext.getStore() });
      return null;
    });
    const erasures: unknown[] = [];
    mockEraseDataSubject.mockImplementation(async (args: unknown) => {
      erasures.push({ tenantId: requestContext.getStore()?.tenantId, args });
      return {};
    });

    const res = await runLandingLeadRetentionSweep();

    expect(res).toEqual({ anonymizedCount: 2, failedOrganizations: 0 });
    expect(storesOnOrgList).toEqual([{ bypassRls: true }]);
    expect(leadReads).toHaveLength(2);
    for (const read of leadReads) {
      expect((read.store as { bypassRls?: boolean }).bypassRls).toBeFalsy();
    }
    expect(leadReads.map((r) => (r.store as { tenantId?: string }).tenantId)).toEqual([
      'org-a',
      'org-b',
    ]);
    expect(leadReads[0].where).toMatchObject({
      organizationId: 'org-a',
      source: 'landing_360',
      status: 'Lead_Recebido',
    });
    expect(leadReads[1].where).toMatchObject({ organizationId: 'org-b' });
    for (const check of activeChecks) {
      expect((check as { bypassRls?: boolean }).bypassRls).toBeFalsy();
    }
    expect(contactReads).toEqual([
      { tenantId: 'org-a', id: 'c-a' },
      { tenantId: 'org-b', id: 'c-b' },
    ]);
    expect(erasures).toEqual([
      { tenantId: 'org-a', args: { organizationId: 'org-a', contactId: 'c-a' } },
      { tenantId: 'org-b', args: { organizationId: 'org-b', contactId: 'c-b' } },
    ]);
  });

  it('falha em uma organização é logada e não impede as demais', async () => {
    mockOrgFindMany.mockResolvedValue([{ id: 'org-a' }, { id: 'org-b' }]);
    mockLeadFindMany.mockImplementation(async () => {
      if (requestContext.getStore()?.tenantId === 'org-a') throw new Error('falha em A');
      return [{ id: 'l-b', contactId: 'c-b' }];
    });
    mockContactFindFirst.mockResolvedValue({ id: 'c-b', name: 'Titular B' });
    mockLeadFindFirst.mockResolvedValue(null);
    mockEraseDataSubject.mockResolvedValue({});

    const res = await runLandingLeadRetentionSweep();

    expect(res).toEqual({ anonymizedCount: 1, failedOrganizations: 1 });
    expect(mockEraseDataSubject).toHaveBeenCalledTimes(1);
    expect(mockEraseDataSubject).toHaveBeenCalledWith({
      organizationId: 'org-b',
      contactId: 'c-b',
    });
  });

  it('falha de todas as organizações é falha do job; titular duplicado anonimiza uma vez', async () => {
    mockLeadFindMany.mockResolvedValue([
      { id: 'l-1', contactId: 'c-1' },
      { id: 'l-2', contactId: 'c-1' },
    ]);
    mockContactFindFirst.mockResolvedValue({ id: 'c-1', name: 'Titular' });
    mockLeadFindFirst.mockResolvedValue(null);
    mockEraseDataSubject.mockResolvedValue({});

    const res = await runLandingLeadRetentionSweep();
    expect(res).toEqual({ anonymizedCount: 1, failedOrganizations: 0 });
    expect(mockEraseDataSubject).toHaveBeenCalledTimes(1);
    expect(mockLeadFindMany.mock.calls[0][0].where.deletedAt).toBeNull();

    mockLeadFindMany.mockRejectedValue(new Error('db fora'));
    await expect(runLandingLeadRetentionSweep()).rejects.toThrow('db fora');
  });

  it('propaga erro quando a descoberta de organizações falha e registra dead-letter no worker', async () => {
    mockOrgFindMany.mockRejectedValueOnce(new Error('db down'));
    await expect(runLandingLeadRetentionSweep()).rejects.toThrow('db down');

    createLandingLeadRetentionWorker();
    mockLeadFindMany.mockResolvedValueOnce([]);
    if (capturedProcessor) {
      await capturedProcessor({});
    }

    workerHandlers.failed?.(
      { id: 'j1', name: 'sweep', attemptsMade: 3, opts: { attempts: 3 } },
      new Error('boom'),
    );
    expect(mockRecordDeadLetter).toHaveBeenCalledTimes(1);

    workerHandlers.error?.(new Error('redis offline'));

    await scheduleLandingLeadRetentionJob();
    expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
      'landing-lead-retention-daily',
      { pattern: '15 4 * * *' },
      { name: 'landing-lead-retention-sweep', data: {} },
    );
  });
});
