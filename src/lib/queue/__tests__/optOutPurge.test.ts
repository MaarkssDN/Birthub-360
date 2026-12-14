import { describe, expect, it, vi } from 'vitest';
import { purgePendingJobsForOptOutScope } from '../optOutPurge.js';

/**
 * Eli — purga por canal/entrada: só escopo global/whatsapp cancela jobs da fila
 * whatsapp-command (única fila de envio por destinatário). Escopo restrito a
 * email/voice não pode cancelar WhatsApp que o titular não pediu para parar.
 */
function mockQueue(jobs: any[]) {
  return { name: 'whatsapp-command', getJobs: vi.fn().mockResolvedValue(jobs) } as any;
}
function job(id: string, data: Record<string, unknown>) {
  return { id, data, remove: vi.fn().mockResolvedValue(undefined) };
}

describe('purgePendingJobsForOptOutScope (Eli)', () => {
  it.each(['email', 'voice'] as const)('escopo %s não purga a fila do WhatsApp', async (scope) => {
    const pending = job('j1', { organizationId: 'org-1', number: '5511999998888' });
    const queue = mockQueue([pending]);

    const result = await purgePendingJobsForOptOutScope(
      { organizationId: 'org-1', scope, subject: { phoneE164: '+5511999998888' } },
      queue,
    );

    expect(result.cancelledJobsCount).toBe(0);
    expect(queue.getJobs).not.toHaveBeenCalled();
    expect(pending.remove).not.toHaveBeenCalled();
  });

  it.each(['global', 'whatsapp'] as const)(
    'escopo %s purga job pendente do mesmo tenant/sujeito',
    async (scope) => {
      const matching = job('j-match', {
        organizationId: 'org-1',
        number: '(11) 99999-8888',
        context: { leadId: 'lead-1' },
      });
      const otherTenant = job('j-other', { organizationId: 'org-2', number: '5511999998888' });
      const queue = mockQueue([matching, otherTenant]);

      const result = await purgePendingJobsForOptOutScope(
        {
          organizationId: 'org-1',
          scope,
          subject: { leadId: 'lead-1', phoneE164: '+5511999998888' },
        },
        queue,
      );

      expect(result).toEqual({ cancelledJobsCount: 1, jobIds: ['j-match'] });
      expect(matching.remove).toHaveBeenCalledOnce();
      expect(otherTenant.remove).not.toHaveBeenCalled();
    },
  );

  it('fila indisponível (null) não lança — registro do opt-out não é desfeito', async () => {
    const result = await purgePendingJobsForOptOutScope(
      { organizationId: 'org-1', scope: 'global', subject: { leadId: 'lead-1' } },
      null,
    );
    expect(result.cancelledJobsCount).toBe(0);
  });
});
