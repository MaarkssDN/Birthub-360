import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assignLeadRoundRobin } from '../leadAssignment.service.js';

const { prismaMock, redisIncrMock, recordLeadFieldChangesMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findMany: vi.fn() },
    lead: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  },
  redisIncrMock: vi.fn(),
  recordLeadFieldChangesMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../lib/queue/redis.js', () => ({
  connection: { incr: (...args: unknown[]) => redisIncrMock(...args) },
}));
vi.mock('../../../lib/logger.js', () => ({ logger: { warn: vi.fn() } }));
vi.mock('../leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChangesMock(...args),
}));

const ZW = '​';
const closers = [{ id: 'user-a' }, { id: 'user-b' }];

describe('assignLeadRoundRobin — artefato de cópia (FIX-PLAYBOOKS-55)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.user.findMany.mockResolvedValue(closers);
    redisIncrMock.mockResolvedValue(1);
  });

  it('organizationId/leadId em variante consultam e gravam a forma limpa', async () => {
    const result = await assignLeadRoundRobin('ｏｒｇ-1', `lead${ZW}-1`);
    expect(result).toBe('user-a');
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      select: { owner: true },
    });
    expect(redisIncrMock).toHaveBeenCalledWith('roundrobin:org-1:last_assigned_index');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: null, deletedAt: null },
      data: { owner: 'user-a' },
    });
  });

  it('organizationId/leadId só-invisível falha explícito sem consultar', async () => {
    await expect(assignLeadRoundRobin(ZW, 'lead-1')).rejects.toThrow(/obrigatórios/);
    await expect(assignLeadRoundRobin('org-1', ZW)).rejects.toThrow(/obrigatórios/);
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
  });

  it('owner só-invisível é sem dono: round-robin atribui', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: ZW });
    const result = await assignLeadRoundRobin('org-1', 'lead-1');
    expect(result).toBe('user-a');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: ZW, deletedAt: null },
      data: { owner: 'user-a' },
    });
  });

  it('owner em variante normaliza persistindo a forma limpa', async () => {
    prismaMock.lead.findFirst.mockResolvedValueOnce({ owner: `ｕｓｅｒ${ZW}-b` });
    const result = await assignLeadRoundRobin('org-1', 'lead-1');
    expect(result).toBe('user-b');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: `ｕｓｅｒ${ZW}-b`, deletedAt: null },
      data: { owner: 'user-b' },
    });
    expect(redisIncrMock).not.toHaveBeenCalled();
  });
});
