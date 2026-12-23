import { beforeEach, describe, expect, it, vi } from 'vitest';

const auditCreateMock = vi.fn();

vi.mock('@/lib/prisma.js', () => ({
  prisma: {
    auditLog: {
      create: (...args: unknown[]) => auditCreateMock(...args),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

const { createAuditLog } = await import(
  '../../../../src/lib/voice-hub/repositories/auditLogRepository.js'
);

describe('voice-hub auditLogRepository.createAuditLog — sanitização de AuditLog.details', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreateMock.mockResolvedValue({ id: 'vh-audit-1' });
  });

  it('mascara e-mail/PII e redacta credenciais antes de persistir details', async () => {
    await createAuditLog({
      organizationId: 'org-vh-1',
      userId: 'admin-1',
      action: 'USER_CREATE_BY_ADMIN',
      details: {
        entityId: 'usr-2',
        targetUserId: 'usr-2',
        email: 'novo.usuario@example.com',
        phone: '(11) 98765-4321',
        token: 'segredo-nao-persistir',
      },
    });

    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    const data = auditCreateMock.mock.calls[0][0].data;
    expect(data.entityId).toBe('usr-2');
    expect(data.details).not.toContain('novo.usuario@example.com');
    expect(data.details).not.toContain('98765-4321');
    expect(data.details).not.toContain('segredo-nao-persistir');

    const parsed = JSON.parse(data.details);
    expect(parsed.targetUserId).toBe('usr-2');
    expect(parsed.email).toBe('[EMAIL_OCULTO]');
    expect(parsed.phone).toContain('[TELEFONE_OCULTO]');
    expect(parsed.token).toBe('[REDACTED]');
  });

  it('preserva details null quando omitido', async () => {
    await createAuditLog({
      organizationId: 'org-vh-1',
      userId: 'admin-1',
      action: 'USER_LOGIN',
    });

    expect(auditCreateMock.mock.calls[0][0].data.details).toBeNull();
  });

  it.each([undefined, '', '   '])(
    'rejeita organizationId ausente/vazio/espaços (%j) sem persistir, mesmo com tenant em details (B2-05)',
    async (organizationId) => {
      await expect(
        createAuditLog({
          organizationId,
          userId: 'admin-1',
          action: 'USER_LOGIN',
          details: { organizationId: 'org-forjada', tenantId: 'org-forjada' },
        }),
      ).rejects.toThrow(/organizationId é obrigatório/);

      expect(auditCreateMock).not.toHaveBeenCalled();
    },
  );

  it('normaliza organizationId confiável como tenantId (B2-04)', async () => {
    await createAuditLog({
      organizationId: ' org-vh-1 ',
      userId: 'admin-1',
      action: 'USER_LOGIN',
      details: { organizationId: 'org-forjada' },
    });

    expect(auditCreateMock.mock.calls[0][0].data.tenantId).toBe('org-vh-1');
  });
});
