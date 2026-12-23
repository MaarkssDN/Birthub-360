import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    cadenceRun: { findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
    cadenceTouchAttempt: { count: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { prisma } from '@/lib/prisma';
import type { CadenceRunState } from '@/features/cadence/domain/cadence';
import { PrismaCadenceRunRepository } from '@/features/cadence/infra/PrismaCadenceRunRepository';

/**
 * FIX-CADENCIAS-56 — artefato de cópia (fullwidth/zero-width) no adaptador
 * Prisma real de runs: o InMemory já casava tenant/status em variante
 * (FIX-CADENCIAS-47), mas o repositório de produção consultava/gravava os
 * ids e enums crus — run gravado em variante não era achado pela forma
 * limpa (worker/rotas), filtro de status em variante virava `undefined`
 * no `in` e status/canal/resultado em variante iam `undefined` pro
 * Prisma. Só-invisível é ausente: não consulta nem grava tenant fantasma.
 * R626-2 intacto: nenhuma trava de consentimento é afrouxada aqui — o
 * opt-out continua decidido antes do dispatch, sobre ids limpos.
 */

const mockedPrisma = prisma as unknown as {
  cadenceRun: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
  cadenceTouchAttempt: {
    count: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn>;
};

const repo = new PrismaCadenceRunRepository();

const VARIANT_ROW = {
  id: 'ｒｕｎ-１',
  organizationId: 'ｏｒｇ-１',
  leadId: 'lead\u200b-1',
  sequenceId: 'ｓｅｑ-１',
  status: 'Ｓｔｏｐｐｅｄ',
  currentTouchOrder: 2,
  stopReason: 'ＯｐｔＯｕｔ',
  startedAt: new Date('2026-08-01T10:00:00Z'),
  lastTouchAt: null,
  pausedAt: null,
  stoppedAt: new Date('2026-08-01T11:00:00Z'),
  createdBy: 'ｕｓｅｒ-１',
  touchAttempts: [
    {
      touchOrder: 1,
      attemptNumber: 1,
      channel: 'ＷｈａｔｓＡｐｐ',
      attemptedAt: new Date('2026-08-01T10:05:00Z'),
      result: 'Ｓｋｉｐｐｅｄ',
      skipReason: 'ｏｐｔ-ｏｕｔ',
      error: null,
      providerMessageId: 'ｃａｌｌ-１２３',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedPrisma.$transaction.mockImplementation(
    async (callback: (tx: unknown) => Promise<unknown>) => callback(mockedPrisma),
  );
});

describe('PrismaCadenceRunRepository — cópia (FIX-CADENCIAS-56)', () => {
  it('findById em variante consulta a forma limpa e devolve ids/enums limpos', async () => {
    mockedPrisma.cadenceRun.findFirst.mockResolvedValue(VARIANT_ROW);

    const run = await repo.findById('ｏｒｇ-１', 'run\u200b-1');

    expect(mockedPrisma.cadenceRun.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'run-1', organizationId: 'org-1' } }),
    );
    expect(run).toMatchObject({
      id: 'run-1',
      organizationId: 'org-1',
      leadId: 'lead-1',
      sequenceId: 'seq-1',
      status: 'stopped',
      stopReason: 'opt-out',
      createdBy: 'user-1',
      attempts: [
        {
          channel: 'whatsapp',
          result: 'skipped',
          skipReason: 'opt-out',
          providerMessageId: 'call-123',
        },
      ],
    });
  });

  it('listByOrganization limpa tenant/status, deduplica e só-invisível/desconhecido não consulta', async () => {
    mockedPrisma.cadenceRun.findMany.mockResolvedValue([VARIANT_ROW]);

    const runs = await repo.listByOrganization('ｏｒｇ-１', {
      status: ['ａｃｔｉｖｅ', 'active', 'ｐａｕｓｅｄ', 'desconhecido'] as never,
    });

    expect(mockedPrisma.cadenceRun.findMany.mock.calls[0][0].where).toEqual({
      organizationId: 'org-1',
      status: { in: ['Active', 'Paused'] },
    });
    expect(runs[0]).toMatchObject({ id: 'run-1', organizationId: 'org-1', status: 'stopped' });

    await expect(repo.listByOrganization('\u200b\ufeff')).resolves.toEqual([]);
    await expect(
      repo.listByOrganization('org-1', { status: ['desconhecido'] as never }),
    ).resolves.toEqual([]);
    await expect(repo.findById('\u200b', 'run-1')).resolves.toBeNull();
    expect(mockedPrisma.cadenceRun.findMany).toHaveBeenCalledTimes(1);
    expect(mockedPrisma.cadenceRun.findFirst).not.toHaveBeenCalled();
  });

  it('save em variante grava ids/enums/providerMessageId na forma limpa', async () => {
    mockedPrisma.cadenceTouchAttempt.count.mockResolvedValue(0);
    mockedPrisma.cadenceRun.upsert.mockResolvedValue({});
    mockedPrisma.cadenceTouchAttempt.createMany.mockResolvedValue({ count: 1 });

    await repo.save({
      id: 'ｒｕｎ-１',
      organizationId: 'ｏｒｇ-１',
      leadId: 'lead\u200b-1',
      sequenceId: 'ｓｅｑ-１',
      status: 'ｓｔｏｐｐｅｄ',
      currentTouchOrder: 2,
      stopReason: 'ｏｐｔ-ｏｕｔ',
      startedAt: new Date('2026-08-01T10:00:00Z'),
      lastTouchAt: null,
      pausedAt: null,
      stoppedAt: new Date('2026-08-01T11:00:00Z'),
      createdBy: 'ｕｓｅｒ-１',
      attempts: [
        {
          touchOrder: 1,
          attemptNumber: 1,
          channel: 'ｗｈａｔｓａｐｐ',
          attemptedAt: new Date('2026-08-01T10:05:00Z'),
          result: 'ｓｋｉｐｐｅｄ',
          skipReason: 'ｏｐｔ-ｏｕｔ',
          error: null,
          providerMessageId: 'ｃａｌｌ-１２３',
        },
      ],
    } as unknown as CadenceRunState);

    expect(mockedPrisma.cadenceTouchAttempt.count).toHaveBeenCalledWith({
      where: { cadenceRunId: 'run-1' },
    });
    expect(mockedPrisma.cadenceRun.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1' },
        create: expect.objectContaining({
          id: 'run-1',
          organizationId: 'org-1',
          leadId: 'lead-1',
          sequenceId: 'seq-1',
          status: 'Stopped',
          stopReason: 'OptOut',
          createdBy: 'user-1',
        }),
        update: expect.objectContaining({ status: 'Stopped', stopReason: 'OptOut' }),
      }),
    );
    expect(mockedPrisma.cadenceTouchAttempt.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          organizationId: 'org-1',
          cadenceRunId: 'run-1',
          channel: 'WhatsApp',
          result: 'Skipped',
          skipReason: 'opt-out',
          providerMessageId: 'call-123',
        }),
      ],
    });
  });

  it('save só-invisível ou enum desconhecido falha explícito sem gravar nada', async () => {
    const base = {
      id: 'run-1',
      organizationId: 'org-1',
      leadId: 'lead-1',
      sequenceId: 'seq-1',
      status: 'active',
      currentTouchOrder: 1,
      stopReason: null,
      startedAt: new Date('2026-08-01T10:00:00Z'),
      lastTouchAt: null,
      pausedAt: null,
      stoppedAt: null,
      createdBy: 'user-1',
      attempts: [],
    };

    await expect(
      repo.save({ ...base, organizationId: '\u200b\ufeff' } as unknown as CadenceRunState),
    ).rejects.toThrow(/organizationId/);
    await expect(
      repo.save({ ...base, status: 'desconhecido' } as unknown as CadenceRunState),
    ).rejects.toThrow(/status/);
    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockedPrisma.cadenceRun.upsert).not.toHaveBeenCalled();
  });
});
