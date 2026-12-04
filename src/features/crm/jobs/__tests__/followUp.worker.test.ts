import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendWhatsAppMessageMock, leadFindManyMock, leadUpdateMock, contactFindUniqueMock } =
  vi.hoisted(() => ({
    sendWhatsAppMessageMock: vi.fn(),
    leadFindManyMock: vi.fn(),
    leadUpdateMock: vi.fn(),
    contactFindUniqueMock: vi.fn(),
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
      findUnique: (...args: unknown[]) => contactFindUniqueMock(...args),
    },
  },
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
    contactFindUniqueMock.mockResolvedValue({
      id: 'contact-1',
      whatsapp: '+5511999990000',
      phone: null,
    });

    const result = await runDailyFollowUpScan();

    expect(result).toEqual({ eligible: 1, sentCount: 1 });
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
