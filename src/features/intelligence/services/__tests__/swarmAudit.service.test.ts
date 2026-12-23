import { beforeEach, describe, expect, it, vi } from 'vitest';

const delegate = vi.hoisted(() => ({
  create: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  groupBy: vi.fn(),
}));
const prismaMock = vi.hoisted(() => ({ prisma: { swarmAuditLog: undefined as unknown } }));
const loggerMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));

vi.mock('../../../../lib/prisma.js', () => prismaMock);
vi.mock('../../../../lib/logger.js', () => ({ logger: loggerMock }));

async function loadService(withDelegate: boolean) {
  vi.resetModules();
  prismaMock.prisma.swarmAuditLog = withDelegate ? delegate : undefined;
  return import('../swarmAudit.service.js');
}

const baseParams = {
  organizationId: 'org-a',
  agentType: 'sdr',
  action: 'send_email',
  parameters: { leadId: 'lead-1' },
  result: 'success' as const,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('swarmAudit.service — logSwarmAction', () => {
  it('persiste a ação com organizationId e registra log informativo', async () => {
    delegate.create.mockResolvedValue({});
    const { logSwarmAction } = await loadService(true);

    await logSwarmAction({ ...baseParams, userId: 'u1', correlationId: 'c1' });

    expect(delegate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-a',
        agentType: 'sdr',
        action: 'send_email',
        result: 'success',
        userId: 'u1',
        correlationId: 'c1',
      }),
    });
    expect(loggerMock.info).toHaveBeenCalled();
  });

  it('não propaga erro de persistência, mas o torna observável no logger', async () => {
    delegate.create.mockRejectedValue(new Error('db down'));
    const { logSwarmAction } = await loadService(true);

    await expect(logSwarmAction(baseParams)).resolves.toBeUndefined();
    expect(loggerMock.error).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      '[SwarmAudit] Erro ao registrar ação',
    );
    expect(loggerMock.info).not.toHaveBeenCalled();
  });

  it('sem delegate: avisa via logger.warn e não persiste', async () => {
    const { logSwarmAction } = await loadService(false);

    await logSwarmAction(baseParams);

    expect(delegate.create).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      { organizationId: 'org-a', agentType: 'sdr', action: 'send_email' },
      expect.stringContaining('não persistida'),
    );
  });

  it.each(['', '   '])(
    'não persiste com organizationId vazio/espaços (%j), mesmo com tenant em parameters (B2-05)',
    async (organizationId) => {
      const { logSwarmAction } = await loadService(true);

      await logSwarmAction({
        ...baseParams,
        organizationId,
        parameters: { organizationId: 'org-forjada', tenantId: 'org-forjada' },
      });

      expect(delegate.create).not.toHaveBeenCalled();
      expect(loggerMock.error).toHaveBeenCalledWith(
        { agentType: 'sdr', action: 'send_email' },
        expect.stringContaining('sem organizationId confiável'),
      );
    },
  );

  it('normaliza organizationId confiável e ignora tenant divergente em parameters (B2-04)', async () => {
    delegate.create.mockResolvedValue({});
    const { logSwarmAction } = await loadService(true);

    await logSwarmAction({
      ...baseParams,
      organizationId: ' org-a ',
      parameters: { organizationId: 'org-b', tenantId: 'org-b' },
    });

    expect(delegate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ organizationId: 'org-a' }),
    });
  });
});

describe('swarmAudit.service — getSwarmAuditLogs', () => {
  const row = {
    id: 'log-1',
    organizationId: 'org-a',
    agentType: 'sdr',
    action: 'send_email',
    parameters: { k: 'v' },
    result: 'error',
    errorMessage: 'falhou',
    userId: null,
    sessionId: 's1',
    correlationId: null,
    ipAddress: null,
    userAgent: null,
    createdAt: new Date('2026-01-02T03:04:05.000Z'),
  };

  it('filtra sempre por organizationId e aplica filtros opcionais e paginação', async () => {
    delegate.findMany.mockResolvedValue([row]);
    delegate.count.mockResolvedValue(1);
    const { getSwarmAuditLogs } = await loadService(true);

    const out = await getSwarmAuditLogs({
      organizationId: 'org-a',
      agentType: 'sdr',
      action: 'send_email',
      result: 'error',
      limit: 10,
      offset: 5,
    });

    const where = {
      organizationId: 'org-a',
      agentType: 'sdr',
      action: 'send_email',
      result: 'error',
    };
    expect(delegate.findMany).toHaveBeenCalledWith({
      where,
      orderBy: { createdAt: 'desc' },
      take: 10,
      skip: 5,
    });
    expect(delegate.count).toHaveBeenCalledWith({ where });
    expect(out.total).toBe(1);
    expect(out.logs[0]).toMatchObject({
      id: 'log-1',
      errorMessage: 'falhou',
      sessionId: 's1',
      userId: undefined,
      correlationId: undefined,
      createdAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('usa defaults (50/0) e só o filtro de tenant quando nada é informado', async () => {
    delegate.findMany.mockResolvedValue([]);
    delegate.count.mockResolvedValue(0);
    const { getSwarmAuditLogs } = await loadService(true);

    const out = await getSwarmAuditLogs({ organizationId: 'org-b' });

    expect(delegate.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-b' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      skip: 0,
    });
    expect(out).toEqual({ logs: [], total: 0 });
  });

  it('lança SwarmAuditUnavailableError (503) quando a tabela não está provisionada', async () => {
    const { getSwarmAuditLogs, SwarmAuditUnavailableError } = await loadService(false);

    const promise = getSwarmAuditLogs({ organizationId: 'org-a' });
    await expect(promise).rejects.toBeInstanceOf(SwarmAuditUnavailableError);
    await expect(promise).rejects.toMatchObject({ statusCode: 503, code: 'AUDIT_UNAVAILABLE' });
  });
});

describe('swarmAudit.service — getSwarmAuditStats', () => {
  it('agrega totais, taxa de sucesso e contagens, sempre escopado por organização', async () => {
    delegate.count.mockResolvedValueOnce(4).mockResolvedValueOnce(3).mockResolvedValueOnce(1);
    delegate.groupBy
      .mockResolvedValueOnce([
        { agentType: 'sdr', _count: 3 },
        { agentType: 'bdr', _count: 1 },
      ])
      .mockResolvedValueOnce([{ action: 'send_email', _count: 4 }]);
    const { getSwarmAuditStats } = await loadService(true);

    const stats = await getSwarmAuditStats('org-a');

    expect(stats).toEqual({
      totalActions: 4,
      successRate: 0.75,
      byAgent: { sdr: 3, bdr: 1 },
      byAction: { send_email: 4 },
      errorsLast24h: 1,
    });
    for (const call of delegate.count.mock.calls) {
      expect(call[0].where.organizationId).toBe('org-a');
    }
    for (const call of delegate.groupBy.mock.calls) {
      expect(call[0].where).toEqual({ organizationId: 'org-a' });
    }
  });

  it('sem registros: successRate 0 (sem divisão por zero)', async () => {
    delegate.count.mockResolvedValue(0);
    delegate.groupBy.mockResolvedValue([]);
    const { getSwarmAuditStats } = await loadService(true);

    const stats = await getSwarmAuditStats('org-a');

    expect(stats.successRate).toBe(0);
    expect(stats.byAgent).toEqual({});
  });

  it('lança erro 503 sem delegate', async () => {
    const { getSwarmAuditStats } = await loadService(false);
    await expect(getSwarmAuditStats('org-a')).rejects.toMatchObject({ statusCode: 503 });
  });
});
