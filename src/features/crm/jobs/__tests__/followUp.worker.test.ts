import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  sendWhatsAppMessageMock,
  leadFindManyMock,
  orgFindManyMock,
  leadUpdateMock,
  contactFindFirstMock,
  checkOptOutMock,
} = vi.hoisted(() => ({
  sendWhatsAppMessageMock: vi.fn(),
  leadFindManyMock: vi.fn(),
  orgFindManyMock: vi.fn(),
  leadUpdateMock: vi.fn(),
  contactFindFirstMock: vi.fn(),
  checkOptOutMock: vi.fn(),
}));

vi.mock('../../../integrations/whatsapp/whatsapp.service.js', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => sendWhatsAppMessageMock(...args),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: {
      findMany: (...args: unknown[]) => orgFindManyMock(...args),
    },
    lead: {
      findMany: (...args: unknown[]) => leadFindManyMock(...args),
      update: (...args: unknown[]) => leadUpdateMock(...args),
    },
    contact: {
      findFirst: (...args: unknown[]) => contactFindFirstMock(...args),
    },
  },
}));

vi.mock('../../../../shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: (...args: unknown[]) => checkOptOutMock(...args),
}));

vi.mock('../../../../lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: false,
}));

vi.mock('../../../../lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
  recordQueueDlqMessage: vi.fn(),
  recordQueueJobCompleted: vi.fn(),
}));

import { runDailyFollowUpScan } from '../followUp.worker.js';

describe('runDailyFollowUpScan — business window enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    orgFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
    sendWhatsAppMessageMock.mockResolvedValue(true);
    leadUpdateMock.mockResolvedValue({});
    checkOptOutMock.mockResolvedValue({ blocked: false, allowed: true, code: null, reason: null });
  });

  it('envia follow-up automático com enforceBusinessWindow: true e leadId no context', async () => {
    leadFindManyMock.mockResolvedValue([
      {
        id: 'lead-followup-1',
        organizationId: 'org-1',
        contactId: 'contact-1',
        customFields: {},
      },
    ]);
    contactFindFirstMock.mockResolvedValue({
      id: 'contact-1',
      whatsapp: '+5511999990000',
      phone: null,
    });

    const result = await runDailyFollowUpScan();

    expect(result).toEqual({
      eligible: 1,
      sentCount: 1,
      skippedOptOut: 0,
      failedOrganizationIds: [],
    });
    expect(checkOptOutMock).toHaveBeenCalledWith('contact-1', 'whatsapp', 'org-1');
    expect(leadUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lead-followup-1', organizationId: 'org-1' } }),
    );
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledWith(
      'org-1',
      '+5511999990000',
      expect.stringContaining('Olá! Tudo bem?'),
      ['Sim, tenho interesse', 'Agora não'],
      {
        leadId: 'lead-followup-1',
        enforceBusinessWindow: true,
        requireOptInConsent: true,
      },
    );
  });
});

describe('runDailyFollowUpScan — opt-out oficial (LGPD B-13) e isolamento de tenant', () => {
  const lead = {
    id: 'lead-1',
    organizationId: 'org-1',
    contactId: 'contact-1',
    customFields: {},
  };

  beforeEach(() => {
    vi.clearAllMocks();
    orgFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
    sendWhatsAppMessageMock.mockResolvedValue(true);
    leadUpdateMock.mockResolvedValue({});
    leadFindManyMock.mockResolvedValue([lead]);
    contactFindFirstMock.mockResolvedValue({ id: 'contact-1', whatsapp: '+5511999990000' });
    checkOptOutMock.mockResolvedValue({ blocked: false, allowed: true, code: null, reason: null });
  });

  it('opt-out ativo (OptOutRecord/flag/anonimizado) → NÃO envia e não toca no lead', async () => {
    checkOptOutMock.mockResolvedValue({
      blocked: true,
      allowed: false,
      code: 'OPT_OUT_SUPPRESSED',
      reason: 'Opt-out registrado',
      matchedBy: 'opt_out_record',
    });

    const result = await runDailyFollowUpScan();

    expect(result).toEqual({
      eligible: 1,
      sentCount: 0,
      skippedOptOut: 1,
      failedOrganizationIds: [],
    });
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
    expect(leadUpdateMock).not.toHaveBeenCalled();
    expect(contactFindFirstMock).not.toHaveBeenCalled();
  });

  it('a checagem roda ANTES de qualquer leitura do telefone e com o tenant do lead', async () => {
    await runDailyFollowUpScan();
    expect(checkOptOutMock.mock.invocationCallOrder[0]).toBeLessThan(
      contactFindFirstMock.mock.invocationCallOrder[0],
    );
    expect(checkOptOutMock).toHaveBeenCalledWith('contact-1', 'whatsapp', 'org-1');
  });

  it('descoberta exclui lead soft-deletado e filtra por organização', async () => {
    await runDailyFollowUpScan();
    expect(leadFindManyMock.mock.calls[0][0].where).toMatchObject({
      deletedAt: null,
      organizationId: 'org-1',
    });
  });

  it('acesso cruzado: contato de OUTRA organização não resolve telefone nem envia', async () => {
    // O filtro explícito por organização faz o contato estrangeiro não ser encontrado.
    contactFindFirstMock.mockImplementation(async (args: { where: { organizationId: string } }) =>
      args.where.organizationId === 'org-OUTRA' ? { id: 'contact-1', whatsapp: '+55119' } : null,
    );

    const result = await runDailyFollowUpScan();

    expect(contactFindFirstMock).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
    });
    expect(result.sentCount).toBe(0);
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
  });

  it('falha ao checar opt-out (erro) não envia e não derruba os demais leads', async () => {
    leadFindManyMock.mockResolvedValue([lead, { ...lead, id: 'lead-2', contactId: 'contact-2' }]);
    checkOptOutMock.mockRejectedValueOnce(new Error('db fora'));
    contactFindFirstMock.mockResolvedValue({ id: 'contact-2', whatsapp: '+5511988880000' });

    const result = await runDailyFollowUpScan();

    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(1);
  });
});

describe('runDailyFollowUpScan — Lead por tenant, sem bypass (B-10)', () => {
  const leadFor = (org: string) => ({
    id: `lead-${org}`,
    organizationId: org,
    contactId: `contact-${org}`,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sendWhatsAppMessageMock.mockResolvedValue(true);
    leadUpdateMock.mockResolvedValue({});
    checkOptOutMock.mockResolvedValue({ blocked: false, allowed: true, code: null, reason: null });
    contactFindFirstMock.mockImplementation(
      async (args: { where: { organizationId: string } }) => ({
        id: 'c',
        whatsapp: `+55119${args.where.organizationId.length}0000000`,
      }),
    );
  });

  it('só Organization é lida sob bypass; Lead é lido sob o tenant de cada organização (A/B)', async () => {
    const { requestContext } = await import('../../../../lib/async-context.js');
    const seen: Array<{ model: string; store: { tenantId?: string; bypassRls?: boolean } }> = [];
    orgFindManyMock.mockImplementation(async () => {
      seen.push({ model: 'organization', store: { ...requestContext.getStore() } });
      return [{ id: 'org-A' }, { id: 'org-B' }];
    });
    leadFindManyMock.mockImplementation(async (args: { where: { organizationId: string } }) => {
      seen.push({ model: 'lead', store: { ...requestContext.getStore() } });
      return [leadFor(args.where.organizationId)];
    });

    const result = await runDailyFollowUpScan();

    expect(result).toMatchObject({ eligible: 2, sentCount: 2, failedOrganizationIds: [] });
    expect(seen[0]).toEqual({ model: 'organization', store: { bypassRls: true } });
    const leadReads = seen.filter((s) => s.model === 'lead');
    expect(leadReads.map((r) => r.store.tenantId)).toEqual(['org-A', 'org-B']);
    for (const r of leadReads) expect(r.store.bypassRls).toBeUndefined();
    // Cada lead só é consultado/enviado dentro do próprio tenant: nada da org A vaza para B.
    expect(sendWhatsAppMessageMock.mock.calls.map((c) => c[0])).toEqual(['org-A', 'org-B']);
    expect(leadUpdateMock.mock.calls.map((c) => c[0].where)).toEqual([
      { id: 'lead-org-A', organizationId: 'org-A' },
      { id: 'lead-org-B', organizationId: 'org-B' },
    ]);
  });

  it('falha na varredura de uma organização não interrompe as outras e é reportada', async () => {
    orgFindManyMock.mockResolvedValue([{ id: 'org-A' }, { id: 'org-B' }]);
    leadFindManyMock.mockImplementation(async (args: { where: { organizationId: string } }) => {
      if (args.where.organizationId === 'org-A') throw new Error('rls/db');
      return [leadFor('org-B')];
    });

    const result = await runDailyFollowUpScan();

    expect(result.failedOrganizationIds).toEqual(['org-A']);
    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock.mock.calls.map((c) => c[0])).toEqual(['org-B']);
  });

  it('aplica teto por organização (mais antigos primeiro)', async () => {
    orgFindManyMock.mockResolvedValue([{ id: 'org-A' }]);
    leadFindManyMock.mockResolvedValue([]);
    await runDailyFollowUpScan();
    expect(leadFindManyMock.mock.calls[0][0]).toMatchObject({
      take: 500,
      orderBy: { lastInteraction: 'asc' },
    });
  });
});
