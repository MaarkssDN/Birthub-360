import { beforeEach, describe, expect, it, vi } from 'vitest';

const auditCreateMock = vi.fn();
const auditFindFirstMock = vi.fn();

vi.mock('../../../src/lib/prisma.js', () => ({
  prisma: {
    lead: { count: vi.fn().mockResolvedValue(1) },
    auditLog: {
      create: (...args: unknown[]) => auditCreateMock(...args),
      findFirst: (...args: unknown[]) => auditFindFirstMock(...args),
    },
  },
}));

const { PrismaRebalanceApprovalStore } = await import(
  '../../../src/features/commercial-intelligence/infra/PrismaRebalanceApprovalStore.js'
);

describe('PrismaRebalanceApprovalStore — sanitização seletiva de note e preservação de idempotência', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreateMock.mockResolvedValue({ id: 'audit-reb-1' });
  });

  it('mascara PII em note e preserva fromOwner/toOwner/leadId/decision para replay idempotente', async () => {
    const store = new PrismaRebalanceApprovalStore();
    const record = {
      approvalId: 'app-1',
      organizationId: 'org-1',
      recommendationId: 'rec-1',
      leadId: 'lead-1',
      fromOwner: 'lucas@example.com',
      toOwner: 'juliana@example.com',
      decision: 'APPROVED' as const,
      note: 'Contato solicitou retorno via titular@example.com ou CPF 123.456.789-09',
      decidedBy: 'user-gestor',
      decidedAt: '2026-12-01T12:00:00.000Z',
      appliedToCrm: false as const,
    };

    await store.save(record, '10.0.0.1');

    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    const savedDetails = auditCreateMock.mock.calls[0][0].data.details as string;
    const parsed = JSON.parse(savedDetails);

    expect(parsed.note).not.toContain('titular@example.com');
    expect(parsed.note).not.toContain('123.456.789-09');
    expect(parsed.note).toContain('[EMAIL_OCULTO]');
    expect(parsed.note).toContain('[CPF_OCULTO]');

    // Campos usados em `samePayload` permanecem preservados para não quebrar replay idempotente
    expect(parsed.leadId).toBe('lead-1');
    expect(parsed.fromOwner).toBe('lucas@example.com');
    expect(parsed.toOwner).toBe('juliana@example.com');
    expect(parsed.decision).toBe('APPROVED');
  });
});
