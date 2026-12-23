import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { selectTenantRoundRobinDeterministic } from '../../../../shared/domain/leadRouting.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-56: cópia de PDF/planilha/página traz fullwidth/zero-width —
 * organização/lead em variante consultavam fantasma (lead sem dono em
 * silêncio), a chave do round-robin fragmentava por grafia, closer legado
 * com role/id em variante ficava fora da rotação e owner em variante gravava
 * com role em variante ficava fora da rotação e owner em variante gravava
 * incasável. Só-invisível vale ausente: sem consultar nem atribuir.
 */
const prismaMock = {
  user: { findMany: vi.fn() },
  lead: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  lead: { update: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const connectionMock = { incr: vi.fn() };
vi.mock('../../../../lib/queue/redis.js', () => ({ connection: connectionMock }));

const loggerMock = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../../../../lib/logger.js', () => ({ logger: loggerMock }));

const recordLeadFieldChanges = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: (...args: unknown[]) => recordLeadFieldChanges(...args),
}));

const { assignLeadRoundRobin } = await import('../assignment.service');

const cleanClosers = [
  { id: 'closer-a', name: '', active: true, onVacation: false, createdAt: new Date('2026-01-01') },
  { id: 'closer-b', name: '', active: true, onVacation: false, createdAt: new Date('2026-01-02') },
];

function expectedFor(orgId: string, cursor: number, candidates = cleanClosers): string {
  return selectTenantRoundRobinDeterministic({
    tenantId: orgId,
    candidates,
    cursor,
    canonicalOrder: 'createdAt-id',
  }).assignedRepId;
}

beforeEach(() => {
  prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
  prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('assignLeadRoundRobin com artefato de cópia', () => {
  it('organização/lead em variante consultam e gravam na forma limpa', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'ｃｌｏｓｅｒ-ａ', role: 'CLOSER', createdAt: new Date('2026-01-01') },
      { id: 'closer-b', role: 'CLOSER', createdAt: new Date('2026-01-02') },
    ]);
    connectionMock.incr.mockResolvedValue(1);

    const result = await assignLeadRoundRobin('ｏｒｇ-１\ufeff', 'ｌｅａｄ-１\u200b');
    const expected = expectedFor('org-1', 0);

    expect(result).toBe(expected);
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-1', role: 'CLOSER' }),
      }),
    );
    expect(connectionMock.incr).toHaveBeenCalledWith('roundrobin:org-1:cursor');
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', owner: null, deletedAt: null },
      data: { owner: expected },
    expect(result).toBe('closer-a');
      expect.objectContaining({ where: { organizationId: 'org-1' } }),
    expect(connectionMock.incr).toHaveBeenCalledWith('roundrobin:org-1:last_assigned_index');
    expect(prismaMock.lead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      data: { owner: 'closer-a' },
    });
    expect(recordLeadFieldChanges).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      { owner: null },
      { owner: expected },
      { owner: 'closer-a' },
      { source: 'round_robin' },
    );
  });

  it('organização ou lead só-invisível é erro observável: não consulta nem atribui', async () => {
    await expect(assignLeadRoundRobin('\u200b\ufeff', 'lead-1')).rejects.toThrow('obrigatórios');
    await expect(assignLeadRoundRobin('org-1', '\u200b')).rejects.toThrow('obrigatórios');

    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    expect(connectionMock.incr).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
  it('organização ou lead só-invisível é ausente: não consulta nem atribui', async () => {
    await expect(assignLeadRoundRobin('\u200b\ufeff', 'lead-1')).resolves.toBeNull();
    await expect(assignLeadRoundRobin('org-1', '\u200b')).resolves.toBeNull();
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordLeadFieldChanges).not.toHaveBeenCalled();
  });

  it('closer legado com role em variante entra na rotação, duplicado nas duas grafias conta uma vez', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'closer-a', role: 'ＣＬＯＳＥＲ', createdAt: new Date('2026-01-01') },
      { id: 'ｃｌｏｓｅｒ-ａ', role: 'CLOSER', createdAt: new Date('2026-01-02') },
      { id: 'sdr-1', role: 'ＳＤＲ', createdAt: new Date('2026-01-03') },
      { id: 'closer-b', role: ' closer ', createdAt: new Date('2026-01-04') },
    ]);
    connectionMock.incr.mockResolvedValue(2);

    const result = await assignLeadRoundRobin('org-1', 'lead-1');

    expect(result).toBe(
      expectedFor('org-1', 1, [
        {
          id: 'closer-a',
          name: '',
          active: true,
          onVacation: false,
          createdAt: new Date('2026-01-01'),
        },
        {
          id: 'closer-b',
          name: '',
          active: true,
          onVacation: false,
          createdAt: new Date('2026-01-04'),
        },
      ]),
    );
    expect(result).toBe('closer-b');
  });

  it('contador textual em variante casa o índice; sem closer real retorna null sem INCR', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'closer-a', role: 'CLOSER', createdAt: new Date('2026-01-01') },
      { id: 'closer-b', role: 'CLOSER', createdAt: new Date('2026-01-02') },
    ]);
    connectionMock.incr.mockResolvedValue('２');

    await expect(assignLeadRoundRobin('org-1', 'lead-1')).resolves.toBe(expectedFor('org-1', 1));

    vi.clearAllMocks();
    prismaMock.lead.findFirst.mockResolvedValue({ owner: null });
    await expect(assignLeadRoundRobin('org-1', 'lead-1')).resolves.toBe('closer-b');
    prismaMock.user.findMany.mockResolvedValue([
      { id: '\u200b', role: 'CLOSER', createdAt: new Date('2026-01-01') },
      { id: 'sdr-1', role: 'SDR', createdAt: new Date('2026-01-02') },
    ]);

    await expect(assignLeadRoundRobin('org-1', 'lead-1')).resolves.toBeNull();
    expect(connectionMock.incr).not.toHaveBeenCalled();
    expect(prismaMock.lead.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });
});
