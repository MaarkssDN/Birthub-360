import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-DEDUP-41: a varredura semanal agrupava cru — organização legada/importada
 * com id em variante (fullwidth/zero-width) rodava em tenant fantasma e
 * reportava 0/0 em silêncio, a mesma org nas duas grafias era varrida duas
 * vezes, org só-invisível virava sucesso fantasma e índice cego gravado na
 * variante (ou só-invisível/vazio) contava como grupo duplicado fantasma ou
 * escondia a duplicata real dividida entre grafias.
 */
const { organizationFindMany, contactGroupBy, loggerWarn } = vi.hoisted(() => ({
  organizationFindMany: vi.fn(),
  contactGroupBy: vi.fn(),
  loggerWarn: vi.fn(),
}));

vi.mock('bullmq', () => ({
  Queue: class {},
  Worker: class {
    on() {}
  },
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: (...args: unknown[]) => organizationFindMany(...args) },
    contact: { groupBy: (...args: unknown[]) => contactGroupBy(...args) },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: loggerWarn, error: vi.fn() },
}));

vi.mock('../../../../lib/queue/deadLetter.js', () => ({
  isFinalAttempt: () => false,
  recordDeadLetter: vi.fn(),
}));

vi.mock('../../../../lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
}));

vi.mock('../../../../lib/queue/redis.js', () => ({
  connection: {},
}));

import { requestContext } from '../../../../lib/async-context.js';
import { runDeduplicationJob } from '../deduplication.worker.js';

describe('runDeduplicationJob — cópia fullwidth/invisível (FIX-DEDUP-41)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('org em variante varre o tenant limpo uma vez só, mesmo listada nas duas grafias', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'ｏｒｇ-１\u200b' }, { id: 'org-1' }]);
    contactGroupBy.mockImplementation(async (args: { by: string[] }) => {
      expect(requestContext.getStore()?.tenantId).toBe('org-1');
      expect(args).toMatchObject({
        where: { organizationId: 'org-1', deletedAt: null },
      });
      return args.by[0] === 'emailIndex'
        ? [{ emailIndex: 'abc123', _count: { emailIndex: 2 } }]
        : [];
    });

    const results = await runDeduplicationJob();

    expect(results).toEqual([
      { organizationId: 'org-1', duplicatesByEmail: 1, duplicatesByPhone: 0 },
    ]);
    expect(contactGroupBy).toHaveBeenCalledTimes(2);
  });

  it('org só-invisível é pulada com aviso, sem varredura fantasma nem sucesso 0/0', async () => {
    organizationFindMany.mockResolvedValue([{ id: '\u200b\ufeff' }, { id: 'org-2' }]);
    contactGroupBy.mockResolvedValue([]);

    const results = await runDeduplicationJob();

    expect(results).toEqual([
      { organizationId: 'org-2', duplicatesByEmail: 0, duplicatesByPhone: 0 },
    ]);
    expect(contactGroupBy).toHaveBeenCalledTimes(2);
    expect(loggerWarn).toHaveBeenCalled();
  });

  it('índice na variante soma com o limpo e índice só-invisível/vazio não conta duplicata', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-1' }]);
    contactGroupBy.mockImplementation(async (args: { by: string[] }) =>
      args.by[0] === 'emailIndex'
        ? [
            { emailIndex: 'ａｂｃ１２３\u200b', _count: { emailIndex: 1 } },
            { emailIndex: 'abc123', _count: { emailIndex: 1 } },
            { emailIndex: '\u200b\ufeff', _count: { emailIndex: 5 } },
            { emailIndex: '', _count: { emailIndex: 3 } },
            { emailIndex: null, _count: { emailIndex: 4 } },
          ]
        : [
            { phoneIndex: 'ｄｅｆ４５６', _count: { phoneIndex: 1 } },
            { phoneIndex: 'def456', _count: { phoneIndex: 2 } },
          ],
    );

    const results = await runDeduplicationJob();

    expect(results).toEqual([
      { organizationId: 'org-1', duplicatesByEmail: 1, duplicatesByPhone: 1 },
    ]);
    // Sem `having` cru: a soma das grafias é que decide o grupo.
    for (const [args] of contactGroupBy.mock.calls) {
      expect(args).not.toHaveProperty('having');
      expect(args._count).toBeDefined();
    }
  });
});
