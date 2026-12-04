// @vitest-environment node
/**
 * NP-O02-S01 / Sanitizer anti-PII WhatsApp — AuditService.log gravava
 * beforeState/afterState/device crus em AuditLog.details. Estados de contato
 * (phoneE164, email, cpf) vazavam para a trilha de auditoria.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auditLogCreateMock = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { auditLog: { create: (...args: unknown[]) => auditLogCreateMock(...args) } },
  isInActiveTransaction: () => false,
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { error: vi.fn() },
}));

const { AuditService } = await import('../../../../src/lib/audit/audit.service.js');

beforeEach(() => {
  vi.clearAllMocks();
  auditLogCreateMock.mockResolvedValue({ id: 'audit-1' });
});

describe('AuditService.log — máscara anti-PII em details', () => {
  it('mascara CPF, e-mail e telefone em beforeState/afterState', async () => {
    await AuditService.log({
      action: 'UPDATE',
      entity: 'Contact',
      entityId: 'contact-1',
      tenantId: 'org-1',
      beforeState: { phone: '+55 11 98765-4321', cpf: '123.456.789-09' },
      afterState: { email: 'cliente@empresa.com.br', whatsapp: '5511912345678' },
    });

    expect(auditLogCreateMock).toHaveBeenCalledTimes(1);
    const data = auditLogCreateMock.mock.calls[0][0].data;
    expect(data.details).not.toContain('123.456.789-09');
    expect(data.details).not.toContain('cliente@empresa.com.br');
    expect(data.details).not.toContain('98765-4321');
    expect(data.details).not.toContain('5511912345678');
    expect(data.details).toContain('[CPF_OCULTO]');
    expect(data.details).toContain('[EMAIL_OCULTO]');
    expect(data.details).toContain('[TELEFONE_OCULTO]');
    // JSON continua parseável — AuditLog.details segue estruturado.
    expect(() => JSON.parse(data.details)).not.toThrow();
  });

  it('preserva details sem PII intacto', async () => {
    await AuditService.log({
      action: 'CREATE',
      entity: 'Lead',
      entityId: 'lead-1',
      tenantId: 'org-1',
      afterState: { stage: 'novo', score: 42 },
    });

    const data = auditLogCreateMock.mock.calls[0][0].data;
    const details = JSON.parse(data.details);
    expect(details.afterState.stage).toBe('novo');
    expect(details.afterState.score).toBe(42);
  });
});
