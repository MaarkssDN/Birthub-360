import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ create: vi.fn(), findMany: vi.fn() }));
vi.mock('../../../lib/prisma.js', () => ({ prisma: { optOutRecord: db } }));

import { PrismaOptOutRepository as LegacyRepository } from '../../../features/cadence/infra/PrismaOptOutRepository.js';
import { PrismaOptOutRepository } from '../PrismaOptOutRepository.js';

const row = {
  id: 'opt-out-1',
  organizationId: 'tenant-a',
  scope: 'Global',
  leadId: 'lead-1',
  email: 'lead@example.test',
  phoneE164: null,
  originChannel: 'email',
  reason: null,
  evidence: null,
  requestedBy: null,
  createdAt: new Date('2026-10-09T12:00:00Z'),
};

describe('shared PrismaOptOutRepository', () => {
  beforeEach(() => vi.resetAllMocks());

  it('preserves the public repository class when importing the legacy path', () => {
    expect(LegacyRepository).toBe(PrismaOptOutRepository);
  });

  it('filters matches by tenant and identifiers and maps global scope', async () => {
    db.findMany.mockResolvedValue([row]);
    const records = await new PrismaOptOutRepository().findMatches('tenant-a', {
      leadId: 'lead-1',
      email: 'lead@example.test',
      phoneE164: null,
    });
    expect(db.findMany).toHaveBeenCalledWith({
      where: {
        organizationId: 'tenant-a',
        OR: [{ leadId: 'lead-1' }, { email: 'lead@example.test' }],
      },
    });
    expect(records[0]).toMatchObject({ organizationId: 'tenant-a', scope: 'global' });
  });

  it('never queries all opt-outs when identifiers are absent', async () => {
    expect(
      await new PrismaOptOutRepository().findMatches('tenant-b', {
        leadId: null,
        email: null,
        phoneE164: null,
      }),
    ).toEqual([]);
    expect(db.findMany).not.toHaveBeenCalled();
  });

  it('persists tenant and scope without discarding opt-out evidence', async () => {
    db.create.mockResolvedValue(row);
    await new PrismaOptOutRepository().create({
      organizationId: 'tenant-a',
      scope: 'global',
      leadId: 'lead-1',
      email: 'lead@example.test',
      phoneE164: null,
      originChannel: 'email',
      reason: 'unsubscribe',
      evidence: 'STOP',
      requestedBy: null,
    });
    expect(db.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'tenant-a',
        scope: 'Global',
        leadId: 'lead-1',
        email: 'lead@example.test',
        phoneE164: null,
        originChannel: 'email',
        reason: 'unsubscribe',
        evidence: 'STOP',
        requestedBy: null,
      },
    });
  });

  // FIX-CADENCIAS-38: chamador direto do adaptador (sem passar pelo serviço
  // central) com artefato de cópia casa a forma limpa — gravado/consultado cru,
  // o registro existia mas nunca bloqueava (bypass de consentimento).
  it('normalizes copied tenant/subject/scope on create and findMatches', async () => {
    db.create.mockResolvedValue(row);
    await new PrismaOptOutRepository().create({
      organizationId: 'ｔｅｎａｎｔ-ａ\ufeff',
      scope: 'ｇｌｏｂａｌ' as never,
      leadId: 'ｌｅａｄ-１\u200b',
      email: 'ＬＥＡＤ＠ＥＸＡＭＰＬＥ．ＴＥＳＴ',
      phoneE164: '（１１） ９８７６５-４３２１',
      originChannel: 'ｉｍｐｏｒｔ' as never,
      reason: 'STOP',
      evidence: 'STOP',
      requestedBy: 'ｕｓｅｒ-１\u200b',
    });
    expect(db.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'tenant-a',
        scope: 'Global',
        leadId: 'lead-1',
        email: 'lead@example.test',
        phoneE164: '+5511987654321',
        originChannel: 'import',
        reason: 'STOP',
        evidence: 'STOP',
        requestedBy: 'user-1',
      },
    });

    db.findMany.mockResolvedValue([row]);
    await new PrismaOptOutRepository().findMatches('ｔｅｎａｎｔ-ａ\ufeff', {
      leadId: 'ｌｅａｄ-１\u200b',
      email: null,
      phoneE164: null,
    });
    expect(db.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'tenant-a', OR: [{ leadId: 'lead-1' }] },
    });
  });

  it('never stores an inert opt-out nor queries a ghost tenant', async () => {
    await expect(
      new PrismaOptOutRepository().create({
        organizationId: '\u200b\ufeff',
        scope: 'global',
        leadId: 'lead-1',
        email: null,
        phoneE164: null,
        originChannel: 'manual',
        reason: null,
        evidence: null,
        requestedBy: null,
      }),
    ).rejects.toThrow(/organizationId/);
    await expect(
      new PrismaOptOutRepository().create({
        organizationId: 'tenant-a',
        scope: 'global',
        leadId: '\u200b\ufeff',
        email: null,
        phoneE164: null,
        originChannel: 'manual',
        reason: null,
        evidence: null,
        requestedBy: null,
      }),
    ).rejects.toThrow(/identificador/);
    expect(db.create).not.toHaveBeenCalled();

    await expect(
      new PrismaOptOutRepository().findMatches('\u200b\ufeff', {
        leadId: 'lead-1',
        email: null,
        phoneE164: null,
      }),
    ).resolves.toEqual([]);
    await expect(new PrismaOptOutRepository().list('\u200b\ufeff')).resolves.toEqual([]);
    expect(db.findMany).not.toHaveBeenCalled();
  });

  it('propagates persistence failures instead of reporting successful suppression', async () => {
    db.findMany.mockRejectedValue(new Error('database unavailable'));
    await expect(
      new PrismaOptOutRepository().findMatches('tenant-a', {
        leadId: 'lead-1',
        email: null,
        phoneE164: null,
      }),
    ).rejects.toThrow('database unavailable');
  });
});
