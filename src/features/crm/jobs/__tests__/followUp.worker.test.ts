import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  sendWhatsAppMessageMock,
  leadFindManyMock,
  leadUpdateMock,
  contactFindFirstMock,
  checkOptOutMock,
} = vi.hoisted(() => ({
  sendWhatsAppMessageMock: vi.fn(),
  leadFindManyMock: vi.fn(),
  leadUpdateMock: vi.fn(),
  contactFindFirstMock: vi.fn(),
  checkOptOutMock: vi.fn(),
}));

vi.mock('../../../integrations/whatsapp/whatsapp.service.js', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => sendWhatsAppMessageMock(...args),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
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

    expect(result).toEqual({ eligible: 1, sentCount: 1, skippedOptOut: 0 });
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

    expect(result).toEqual({ eligible: 1, sentCount: 0, skippedOptOut: 1 });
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

  it('descoberta cross-tenant (bypass) exclui lead soft-deletado', async () => {
    await runDailyFollowUpScan();
    expect(leadFindManyMock.mock.calls[0][0].where).toMatchObject({ deletedAt: null });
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

describe('runDailyFollowUpScan — paginação keyset em lotes (P1-1, Cora 16)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendWhatsAppMessageMock.mockResolvedValue(true);
    leadUpdateMock.mockResolvedValue({});
    contactFindFirstMock.mockResolvedValue({ id: 'contact-1', whatsapp: '+5511999990000' });
    checkOptOutMock.mockResolvedValue({ blocked: false, allowed: true, code: null, reason: null });
  });

  it('lote cheio busca o próximo com cursor (lastInteraction, id) e select enxuto', async () => {
    const base = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const batch = Array.from({ length: 200 }, (_, i) => ({
      id: `lead-${String(i).padStart(3, '0')}`,
      organizationId: 'org-1',
      contactId: 'contact-1',
      lastInteraction: new Date(base.getTime() + i * 1000),
    }));
    const tail = [
      {
        id: 'lead-200',
        organizationId: 'org-1',
        contactId: 'contact-1',
        lastInteraction: new Date(base.getTime() + 200 * 1000),
      },
    ];
    leadFindManyMock.mockResolvedValueOnce(batch).mockResolvedValueOnce(tail);

    const result = await runDailyFollowUpScan();

    expect(result).toEqual({ eligible: 201, sentCount: 201, skippedOptOut: 0 });
    expect(leadFindManyMock).toHaveBeenCalledTimes(2);
    const firstCall = leadFindManyMock.mock.calls[0][0];
    expect(firstCall.take).toBe(200);
    expect(firstCall.select).toEqual({
      id: true,
      organizationId: true,
      contactId: true,
      lastInteraction: true,
    });
    expect(firstCall.orderBy).toEqual([{ lastInteraction: 'asc' }, { id: 'asc' }]);
    const secondCall = leadFindManyMock.mock.calls[1][0];
    expect(secondCall.where.OR).toEqual([
      { lastInteraction: { gt: batch[199].lastInteraction } },
      { lastInteraction: batch[199].lastInteraction, id: { gt: 'lead-199' } },
    ]);
  });
});
