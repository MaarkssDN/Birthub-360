import { describe, expect, it, vi } from 'vitest';

/**
 * R1 (G4 #1445) — a trilha de merge/unmerge passa pelo sanitizador REAL de
 * auditoria (`sanitizeAuditPayload` via `AuditService.log` real; só prisma e
 * logger são mockados). Os testes dos serviços mockam o AuditService inteiro,
 * então nada provava que `reassignedIds`/`mergeAuditLogId` sobrevivem à
 * sanitização — se o sanitizador redactasse/mascarasse esses campos, o plano
 * de unmerge leria trilha sem IDs. Aqui a trilha gravada (details capturado do
 * `prisma.auditLog.create`) é relida pelos planos reais Lead/Company.
 */
const auditLogCreate = vi.fn(async () => ({ id: 'audit-1' }));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: { auditLog: { create: (...args: unknown[]) => auditLogCreate(...(args as [])) } },
  runInTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
  isInActiveTransaction: () => false,
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { AuditService } = await import('../../../../lib/audit/audit.service.js');
const { sanitizeAuditPayload } = await import('../../../../lib/security/auditSanitizer.js');
const { planLeadUnmerge } = await import('../LeadDeduplicationService.js');
const { planCompanyUnmerge } = await import('../CompanyDeduplicationService.js');

// IDs no formato cuid() real (alfanumérico sem separador), como no schema.
const SURVIVOR_ID = 'cm8x1a2b30000abcd1234ef56';
const DUPLICATE_ID = 'cm8x1a2b30001abcd1234ef57';
const ROW_ID = 'cm8x1a2b30002abcd1234ef58';
const MERGE_AUDIT_LOG_ID = 'cm8x1a2b30003abcd1234ef59';

async function recordedDetails(): Promise<string> {
  const call = auditLogCreate.mock.calls.at(-1) as unknown as [{ data: { details: string } }];
  return call[0].data.details;
}

describe('R1 — trilha de unmerge sobrevive ao sanitizador real de auditoria', () => {
  it('sanitizeAuditPayload preserva reassignedIds e mergeAuditLogId', () => {
    const out = sanitizeAuditPayload({
      beforeState: { mergeAuditLogId: MERGE_AUDIT_LOG_ID },
      afterState: {
        mergeAuditLogId: MERGE_AUDIT_LOG_ID,
        survivorId: SURVIVOR_ID,
        duplicateIds: [DUPLICATE_ID],
        reassignmentCounts: { note: 1 },
        reassignedIds: { note: { [DUPLICATE_ID]: [ROW_ID] } },
        reassignedIdsTruncated: false,
      },
    }) as {
      beforeState: { mergeAuditLogId: string };
      afterState: {
        mergeAuditLogId: string;
        reassignedIds: Record<string, Record<string, string[]>>;
      };
    };
    expect(out.beforeState.mergeAuditLogId).toBe(MERGE_AUDIT_LOG_ID);
    expect(out.afterState.mergeAuditLogId).toBe(MERGE_AUDIT_LOG_ID);
    expect(out.afterState.reassignedIds).toEqual({ note: { [DUPLICATE_ID]: [ROW_ID] } });
  });

  it('AuditService.log real grava details que planLeadUnmerge relê com os IDs', async () => {
    await AuditService.log({
      action: 'LEAD_MERGE',
      entity: 'Lead',
      entityId: SURVIVOR_ID,
      tenantId: 'org-1',
      beforeState: { reason: 'lead_deduplication_by_contact' },
      afterState: {
        survivorId: SURVIVOR_ID,
        duplicateIds: [DUPLICATE_ID],
        reassignmentCounts: { note: 1 },
        reassignedIds: { note: { [DUPLICATE_ID]: [ROW_ID] } },
        reassignedIdsTruncated: false,
      },
    });
    const plan = planLeadUnmerge(await recordedDetails());
    expect(plan.survivorId).toBe(SURVIVOR_ID);
    expect(plan.duplicateIds).toEqual([DUPLICATE_ID]);
    expect(plan.reassignedIds).toEqual({ note: { [DUPLICATE_ID]: [ROW_ID] } });
  });

  it('AuditService.log real grava details que planCompanyUnmerge relê com os IDs', async () => {
    await AuditService.log({
      action: 'COMPANY_MERGE',
      entity: 'Company',
      entityId: SURVIVOR_ID,
      tenantId: 'org-1',
      beforeState: { reason: 'company_deduplication' },
      afterState: {
        survivorId: SURVIVOR_ID,
        duplicateIds: [DUPLICATE_ID],
        reassignmentCounts: { contact: 1, accountScore: 2 },
        reassignedIds: { contact: { [DUPLICATE_ID]: [ROW_ID] } },
        reassignedIdsTruncated: false,
      },
    });
    const plan = planCompanyUnmerge(await recordedDetails());
    expect(plan.survivorId).toBe(SURVIVOR_ID);
    expect(plan.duplicateIds).toEqual([DUPLICATE_ID]);
    expect(plan.reassignedIds).toEqual({ contact: { [DUPLICATE_ID]: [ROW_ID] } });
  });
});
