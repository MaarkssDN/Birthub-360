import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-AGENDA-52: proposta de tarefa da IA com artefato de cópia (fullwidth/invisível) casa a
// forma limpa — lead/data/tipo/responsável não viram fantasma nem proposta quebrada.

const getTenantIdMock = vi.fn<() => string | undefined>();
vi.mock('../../../../lib/async-context.js', () => ({
  getTenantId: () => getTenantIdMock(),
}));

const leadFindFirstMock = vi.fn();
const pendingActionCreateMock = vi.fn();
const pendingActionFindUniqueMock = vi.fn();
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: (...args: unknown[]) => leadFindFirstMock(...args) },
    aIPendingAction: {
      create: (...args: unknown[]) => pendingActionCreateMock(...args),
      findUnique: (...args: unknown[]) => pendingActionFindUniqueMock(...args),
    },
  },
}));

import { createFollowUpTaskTool } from '../opsPendingActions.tool.js';

describe('createFollowUpTaskTool — artefato de cópia (FIX-AGENDA-52)', () => {
  beforeEach(() => {
    getTenantIdMock.mockReset();
    leadFindFirstMock.mockReset();
    pendingActionCreateMock.mockReset();
    pendingActionFindUniqueMock.mockReset();
  });

  it('lead/data/tipo/responsável em variante consultam e gravam na forma limpa', async () => {
    getTenantIdMock.mockReturnValue('ｏｒｇ-１\ufeff');
    leadFindFirstMock.mockResolvedValue({ id: 'lead-1' });
    pendingActionCreateMock.mockResolvedValue({ id: 'pending-1' });

    const result = await createFollowUpTaskTool.invoke({
      leadId: 'ｌｅａｄ-１\u200b',
      date: '２０２６-０８-０５Ｔ１４:００:００.０００Ｚ',
      type: 'Follow-up',
      observations: 'Retomar\u200b proposta.',
      owner: 'Ｍａｒｉａ\ufeff Souza',
    });

    expect(leadFindFirstMock).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      select: { id: true },
    });
    expect(pendingActionCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        idempotencyKey: expect.stringContaining('ops:create_follow_up:lead-1:2026-08-05'),
        payload: {
          leadId: 'lead-1',
          date: '2026-08-05T14:00:00.000Z',
          type: 'Follow-up',
          observations: 'Retomar proposta.',
          owner: 'Maria Souza',
        },
      }),
    });
    expect(result).toContain('aguardando aprovação humana');
  });

  it('lead/data só-invisível é recusado sem consultar nem propor', async () => {
    getTenantIdMock.mockReturnValue('org-1');

    const semLead = await createFollowUpTaskTool.invoke({
      leadId: '\u200b\ufeff',
      date: '2026-08-05T14:00:00.000Z',
    });
    const semData = await createFollowUpTaskTool.invoke({
      leadId: 'lead-1',
      date: '\u200b',
    });

    expect(semLead).toContain('Erro');
    expect(semData).toContain('Erro');
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(pendingActionCreateMock).not.toHaveBeenCalled();
  });

  it('responsável/observações só-invisível valem como ausentes, sem fantasma no payload', async () => {
    getTenantIdMock.mockReturnValue('org-1');
    leadFindFirstMock.mockResolvedValue({ id: 'lead-1' });
    pendingActionCreateMock.mockResolvedValue({ id: 'pending-1' });

    await createFollowUpTaskTool.invoke({
      leadId: 'lead-1',
      date: '2026-08-05T14:00:00.000Z',
      observations: '\u200b\ufeff',
      owner: '\u200b',
    });

    expect(pendingActionCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        payload: expect.objectContaining({ observations: null, owner: null }),
      }),
    });
  });
});
