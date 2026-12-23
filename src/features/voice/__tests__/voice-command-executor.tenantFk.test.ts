import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-TENANT-FK-GUARD-20261215 — comandos de voz que gravam Activity
 * (SCHEDULE_MEETING/QUALIFY_LEAD/SEND_PROPOSAL) aceitavam o `leadId` do
 * comando sem conferir o tenant. Lead de outra organização: nada é
 * gravado e o resultado não afirma execução (B-07).
 */
const m = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  activityCreate: vi.fn(),
  leadUpdateMany: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst, updateMany: m.leadUpdateMany },
    activity: { create: m.activityCreate },
  },
}));

vi.mock('../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: vi.fn().mockResolvedValue(undefined) },
}));

vi.mock('../../integrations/birth-voice/callSuppression.service.js', () => ({
  recordOptOut: vi.fn(),
}));

import { VoiceCommandExecutorService } from '../voice-command-executor.service.js';

const executor = new VoiceCommandExecutorService();
const base = {
  id: 'cmd-1',
  sessionId: 'sess-1',
  organizationId: 'org-a',
  parameters: {},
};

beforeEach(() => {
  vi.clearAllMocks();
  m.activityCreate.mockResolvedValue({ id: 'act-1' });
  m.leadUpdateMany.mockResolvedValue({ count: 1 });
});

describe('VoiceCommandExecutor — guarda de FK por tenant', () => {
  it.each(['SCHEDULE_MEETING', 'QUALIFY_LEAD', 'SEND_PROPOSAL'] as const)(
    '%s com lead de outro tenant não grava Activity',
    async (type) => {
      m.leadFindFirst.mockResolvedValue(null);
      const result = await executor.executeCommand({
        ...base,
        type,
        leadId: 'lead-de-outro-tenant',
      } as never);
      expect(result).toMatchObject({ executed: false, error: 'LEAD_NOT_IN_TENANT' });
      expect(m.activityCreate).not.toHaveBeenCalled();
    },
  );

  it('SCHEDULE_MEETING com lead do próprio tenant executa', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    const result = await executor.executeCommand({
      ...base,
      type: 'SCHEDULE_MEETING',
      leadId: 'lead-1',
    } as never);
    expect(result).toMatchObject({ executed: true });
    expect(m.activityCreate).toHaveBeenCalledTimes(1);
  });
});
