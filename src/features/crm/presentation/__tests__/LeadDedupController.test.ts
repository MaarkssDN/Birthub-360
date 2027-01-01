import { describe, expect, it, vi } from 'vitest';
import {
  LeadDedupController,
  parseLeadMergeBody,
  parseLeadUnmergeBody,
} from '../LeadDedupController.js';

describe('parseLeadMergeBody (FIX-CODIGO-3-20261215)', () => {
  it('corpo ausente mantém comportamento anterior (sem grupos confirmados)', () => {
    expect(parseLeadMergeBody(undefined)).toEqual({ ok: true });
    expect(parseLeadMergeBody({})).toEqual({
      ok: true,
      confirmedGroups: undefined,
      maxGroups: undefined,
    });
  });

  it('aceita grupos confirmados e maxGroups válidos', () => {
    expect(
      parseLeadMergeBody({
        groups: [{ contactId: 'c1', survivorId: 's1', duplicateIds: ['d1', 'd2'] }],
        maxGroups: 10,
      }),
    ).toEqual({
      ok: true,
      confirmedGroups: [{ contactId: 'c1', survivorId: 's1', duplicateIds: ['d1', 'd2'] }],
      maxGroups: 10,
    });
  });

  it('rejeita payload malformado em vez de mesclar silenciosamente', () => {
    for (const body of [
      'texto',
      { groups: 'c1' },
      { groups: [{ contactId: 'c1', survivorId: 's1', duplicateIds: [] }] },
      { groups: [{ contactId: 'c1', survivorId: 's1', duplicateIds: ['s1'] }] },
      { groups: [{ contactId: '', survivorId: 's1', duplicateIds: ['d1'] }] },
      { maxGroups: 0 },
      { maxGroups: 1.5 },
    ]) {
      expect(parseLeadMergeBody(body).ok).toBe(false);
    }
  });
});

describe('LeadDedupController.merge', () => {
  it('repassa grupos confirmados ao serviço e responde 400 em payload inválido sem chamar o serviço', async () => {
    const deduplicateByEmail = vi.fn(async () => ({
      merged: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    }));
    const controller = new LeadDedupController({ deduplicateByEmail } as never);
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    await controller.merge(
      {
        user: { organizationId: 'org-1' },
        body: { groups: [{ contactId: 'c1', survivorId: 's1', duplicateIds: ['d1'] }] },
      } as never,
      res as never,
      next,
    );
    expect(deduplicateByEmail).toHaveBeenCalledWith('org-1', {
      confirmedGroups: [{ contactId: 'c1', survivorId: 's1', duplicateIds: ['d1'] }],
      maxGroups: undefined,
    });
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { merged: 1, groupsProcessed: 1, groupsSkippedStale: 0, groupsRemaining: 0 },
    });

    deduplicateByEmail.mockClear();
    await controller.merge(
      { user: { organizationId: 'org-1' }, body: { groups: [{ contactId: 'c1' }] } } as never,
      res as never,
      next,
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deduplicateByEmail).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});

describe('FIX-CODIGO-12-20261215 — unmerge exposto', () => {
  it('parse exige mergeAuditLogId', () => {
    expect(parseLeadUnmergeBody({})).toMatchObject({ ok: false });
    expect(parseLeadUnmergeBody({ mergeAuditLogId: 'audit-1' })).toEqual({
      ok: true,
      mergeAuditLogId: 'audit-1',
    });
  });

  it('controller repassa ao serviço e guarda de estado vira 409', async () => {
    const executeLeadUnmerge = vi
      .fn()
      .mockResolvedValueOnce({ survivorId: 's1', restoredDuplicateIds: ['d1'] })
      .mockRejectedValueOnce(new Error('executeLeadUnmerge: merge já desfeito'));
    const controller = new LeadDedupController({ executeLeadUnmerge } as never);
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    const req = { user: { organizationId: 'org-1' }, body: { mergeAuditLogId: 'audit-1' } };

    await controller.unmerge(req as never, res as never, next);
    expect(executeLeadUnmerge).toHaveBeenCalledWith('org-1', 'audit-1');
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { survivorId: 's1', restoredDuplicateIds: ['d1'] },
    });

    await controller.unmerge(req as never, res as never, next);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(next).not.toHaveBeenCalled();
  });
});
