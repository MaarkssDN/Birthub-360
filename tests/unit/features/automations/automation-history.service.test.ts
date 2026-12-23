import { beforeEach, describe, expect, it, vi } from 'vitest';

const auditCreateMock = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    auditLog: {
      create: (...args: unknown[]) => auditCreateMock(...args),
    },
  },
}));

const { automationHistoryService } = await import(
  '../../../../src/features/automations/automation-history.service.js'
);

describe('automationHistoryService — sanitização de AuditLog.details', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreateMock.mockResolvedValue({ id: 'audit-1' });
  });

  it('mascara PII em eventData/actionConfig/error, redacta segredos e preserva chaves do scanner', async () => {
    const startedAt = new Date('2026-12-01T10:00:00.000Z');
    const finishedAt = new Date('2026-12-01T10:00:01.000Z');

    await automationHistoryService.record({
      automationId: 'auto-1',
      automationName: 'Notificar estagnação',
      organizationId: 'org-1',
      correlationId: 'corr-1',
      trigger: 'Lead estagnado',
      entity: 'Lead',
      entityId: 'lead-123',
      action: 'Notificar equipe',
      actionConfig: {
        credential: 'cred-secreta',
        contactEmail: 'titular@example.com',
      },
      eventData: {
        owner: 'vendedor@example.com',
        phone: '(11) 98765-4321',
        cpf: '123.456.789-09',
        streakKey: '2026-11-25T12:00:00.000Z',
      },
      status: 'success',
      startedAt,
      finishedAt,
      error: 'Falha ao enviar para titular@example.com (Bearer tok_real_123456)',
    });

    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    const rawDetails = auditCreateMock.mock.calls[0][0].data.details as string;
    const details = JSON.parse(rawDetails);

    expect(rawDetails).not.toContain('titular@example.com');
    expect(rawDetails).not.toContain('vendedor@example.com');
    expect(rawDetails).not.toContain('123.456.789-09');
    expect(rawDetails).not.toContain('98765-4321');
    expect(rawDetails).not.toContain('cred-secreta');
    expect(rawDetails).not.toContain('tok_real_123456');

    expect(details.actionConfigSnapshot.credential).toBe('[REDACTED]');
    expect(details.actionConfigSnapshot.contactEmail).toBe('[EMAIL_OCULTO]');
    expect(details.eventData.owner).toBe('[EMAIL_OCULTO]');
    expect(details.eventData.cpf).toBe('[CPF_OCULTO]');
    expect(details.eventData.phone).toContain('[TELEFONE_OCULTO]');
    expect(details.error).toContain('[EMAIL_OCULTO]');

    // Contrato de consulta do stagnation-scanner.service.ts (`contains` em string JSON)
    expect(rawDetails).toContain('"entityId":"lead-123"');
    expect(rawDetails).toContain('"streakKey":"2026-11-25T12:00:00.000Z"');
    expect(rawDetails).toContain('"status":"success"');
  });
});
