import { describe, it, expect, vi, beforeEach } from 'vitest';
import { activityService } from '@/features/activities/services/activity.service';
import { prisma, runInTransaction } from '@/lib/prisma';

vi.mock('@/lib/prisma', () => {
  const prismaMock = {
    activity: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      findFirstOrThrow: vi.fn(),
      delete: vi.fn(),
    },
    timelineEvent: {
      create: vi.fn(),
    },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    automation: { findMany: vi.fn().mockResolvedValue([]) },
    // assertActivityLeadInTenant (Agente 41, ONDA3) valida leadId contra organizationId.
    lead: { findFirst: vi.fn() },
  };
  return {
    prisma: prismaMock,
    // create()/update() usam runInTransaction (B1 do despacho-09, parecer 15 #40 L1): o mock
    // executa o callback com um tx que delega aos mesmos mocks de model — os asserts em
    // prisma.activity.*/prisma.timelineEvent.* continuam cobrindo as escritas "dentro do tx".
    runInTransaction: vi.fn(
      (fn: (tx: { activity: unknown; timelineEvent: unknown }) => unknown) =>
        fn({ activity: prismaMock.activity, timelineEvent: prismaMock.timelineEvent }),
    ),
  };
});

describe('ActivityService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Lead existe no tenant por padrão — os testes de create/update assumem vínculo válido.
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: 'lead-1' } as never);
  });

  const mockActivity = {
    id: '1',
    type: 'Ligação' as const,
    owner: 'John',
    date: new Date('2024-01-01T10:00:00Z'),
    status: 'Pendente' as const,
    leadId: 'lead-1',
  };

  it('should find all activities without date, paginated', async () => {
    vi.mocked(prisma.activity.findMany).mockResolvedValue([mockActivity as never]);
    vi.mocked(prisma.activity.count).mockResolvedValue(1);
    const result = await activityService.findAll('test-org-id');
    expect(prisma.activity.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'test-org-id', deletedAt: null },
      include: { lead: { include: { company: true, contact: true } } },
      orderBy: [
        { date: 'asc' },
        { time: { sort: 'asc', nulls: 'last' } },
        { id: 'asc' },
      ],
      skip: 0,
      take: 50,
    });
    expect(result).toEqual({
      data: [mockActivity],
      meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
    });
  });

  it('should find all activities with date filter', async () => {
    vi.mocked(prisma.activity.findMany).mockResolvedValue([mockActivity as never]);
    vi.mocked(prisma.activity.count).mockResolvedValue(1);
    const dateStr = '2024-01-01T10:00:00Z';
    const result = await activityService.findAll('test-org-id', dateStr);
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { date: expect.any(Object), organizationId: 'test-org-id', deletedAt: null },
      }),
    );
    expect(result.data).toEqual([mockActivity]);
  });

  it('should paginate activities with a custom page and limit', async () => {
    vi.mocked(prisma.activity.findMany).mockResolvedValue([mockActivity as never]);
    vi.mocked(prisma.activity.count).mockResolvedValue(120);
    const result = await activityService.findAll('test-org-id', undefined, 2, 20);
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 20 }),
    );
    expect(result.meta).toEqual({ total: 120, page: 2, limit: 20, totalPages: 6 });
  });

  it('should filter activities by leadId, status and type', async () => {
    vi.mocked(prisma.activity.findMany).mockResolvedValue([mockActivity as never]);
    vi.mocked(prisma.activity.count).mockResolvedValue(1);
    await activityService.findAll('test-org-id', undefined, 1, 50, {
      leadId: 'lead-1',
      status: 'Pendente',
      type: 'Ligação',
    });
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'test-org-id', leadId: 'lead-1' }),
      }),
    );
  });

  it('should create an activity and a timeline event', async () => {
    const input = {
      type: 'Ligação' as const,
      owner: 'John',
      date: '2024-01-01T10:00:00Z',
      leadId: 'lead-1',
      status: 'Pendente' as const,
    };
    vi.mocked(prisma.activity.create).mockResolvedValue(mockActivity as never);
    const result = await activityService.create('test-org-id', input);
    // Activity + TimelineEvent vão na MESMA transação via runInTransaction (B1 do despacho-09) —
    // antes eram awaits soltos e uma falha no timeline deixava a Activity gravada sem evento.
    expect(runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: 'test-org-id',
    });
    expect(prisma.activity.create).toHaveBeenCalled();
    expect(prisma.timelineEvent.create).toHaveBeenCalled();
    expect(result).toEqual(mockActivity);
  });

  it('should interpret date-only (YYYY-MM-DD) as civil day in the user timezone, not UTC', async () => {
    const input = {
      type: 'Ligação' as const,
      owner: 'John',
      date: '2026-11-23',
      leadId: 'lead-1',
      status: 'Pendente' as const,
    };
    vi.mocked(prisma.activity.create).mockResolvedValue(mockActivity as never);
    await activityService.create('test-org-id', input);
    // Regressão off-by-one (handoff 45): '2026-11-23' NÃO pode virar 2026-11-23T00:00:00Z
    // (que em America/Sao_Paulo renderiza 22/11). O correto é 03:00Z (meia-noite local).
    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ date: new Date('2026-11-23T03:00:00.000Z') }),
      }),
    );
  });

  // Achado da auditoria de forecast/BI (Onda 7): ferramenta de IA em
  // src/features/intelligence/tools/opsTools.ts cria uma Activity para um vendedor humano
  // executar, mas atribuía 'Enxame de IA Birth Hub 360' como owner quando nenhum era informado —
  // nome fabricado mascarando ausência de responsável real. Este teste garante que a persistência
  // rejeita esse valor na origem, para esse chamador e qualquer outro futuro.
  it('should reject a fabricated placeholder owner instead of persisting it', async () => {
    const input = {
      type: 'Ligação' as const,
      owner: 'Enxame de IA Birth Hub 360',
      date: '2024-01-01T10:00:00Z',
      leadId: 'lead-1',
      status: 'Pendente' as const,
    };
    await expect(activityService.create('test-org-id', input)).rejects.toThrow(
      /não é um responsável real/,
    );
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('should reject a fabricated placeholder owner on update too', async () => {
    vi.mocked(prisma.activity.findFirst).mockResolvedValue(mockActivity as never);
    await expect(
      activityService.update('test-org-id', '1', { owner: 'Vendedor 1' }),
    ).rejects.toThrow(/não é um responsável real/);
    expect(prisma.activity.update).not.toHaveBeenCalled();
  });

  it('should update an activity', async () => {
    vi.mocked(prisma.activity.findFirst).mockResolvedValue(mockActivity as never);
    vi.mocked(prisma.activity.update).mockResolvedValue({
      ...mockActivity,
      status: 'Concluída',
    } as never);

    const result = await activityService.update('test-org-id', '1', {
      status: 'Concluída' as const,
    });
    // R2 do parecer Silas: assert direto de que update executa Activity.update +
    // TimelineEvent.create DENTRO de runInTransaction (mesmo tx), não em promises soltas.
    expect(runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: 'test-org-id',
    });
    expect(prisma.activity.update).toHaveBeenCalled();
    expect(prisma.timelineEvent.create).toHaveBeenCalled();
    expect(result.status).toBe('Concluída');
  });

  it('should throw error when updating non-existent activity', async () => {
    vi.mocked(prisma.activity.findFirst).mockResolvedValue(null);
    await expect(
      activityService.update('test-org-id', '1', { status: 'Concluída' as const }),
    ).rejects.toThrow('Activity not found');
  });

  it('should soft-delete an activity (mesmo comportamento do PrismaActivityRepository)', async () => {
    vi.mocked(prisma.activity.findFirst).mockResolvedValue(mockActivity as never);
    vi.mocked(prisma.activity.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.activity.findFirstOrThrow).mockResolvedValue(mockActivity as never);
    await activityService.delete('test-org-id', '1');
    // Escrita escopada por tenant+soft-delete, não só o pré-check.
    expect(prisma.activity.updateMany).toHaveBeenCalledWith({
      where: { id: '1', organizationId: 'test-org-id', deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });
    expect(prisma.activity.delete).not.toHaveBeenCalled();
  });
});
