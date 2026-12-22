import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Governança G6: escrita atômica tenant-scoped — update/delete filtram
 *  {id, organizationId} na própria escrita, sem janela TOCTOU por id puro. */
const findFirstMock = vi.fn();
const updateManyMock = vi.fn();
const deleteManyMock = vi.fn();
const createMock = vi.fn();
const versionCreateMock = vi.fn();
const runInTransactionMock = vi.fn();
const queryRawMock = vi.fn();
vi.mock('../../../../lib/prisma.js', () => {
  const prisma = {
    automation: {
      findFirst: (...args: unknown[]) => findFirstMock(...args),
      create: (...args: unknown[]) => createMock(...args),
      updateMany: (...args: unknown[]) => updateManyMock(...args),
      deleteMany: (...args: unknown[]) => deleteManyMock(...args),
    },
    automationVersion: {
      create: (...args: unknown[]) => versionCreateMock(...args),
    },
    $queryRaw: (...args: unknown[]) => queryRawMock(...args),
  };
  return {
    prisma,
    // Simula a unidade de trabalho: tudo dentro do callback roda na mesma tx;
    // se o callback lança, a transação real faz rollback das duas escritas.
    runInTransaction: (fn: (tx: typeof prisma) => Promise<unknown>, opts: unknown) => {
      runInTransactionMock(opts);
      return fn(prisma);
    },
  };
});

import { PrismaAutomationRepository } from '../PrismaAutomationRepository.js';

const row = {
  id: 'auto-1',
  organizationId: 'org-1',
  name: 'Regra',
  enabled: false,
  trigger: 'Lead_Criado',
  conditions: null,
  action: 'Notificar_Equipe',
  actionConfig: {},
};

describe('PrismaAutomationRepository — escrita tenant-scoped', () => {
  beforeEach(() => {
    findFirstMock.mockReset();
    updateManyMock.mockReset();
    deleteManyMock.mockReset();
    createMock.mockReset();
    versionCreateMock.mockReset();
    runInTransactionMock.mockReset();
    queryRawMock.mockReset();
  });

  it('update grava com filtro {id, organizationId} e relê tenant-scoped', async () => {
    findFirstMock.mockResolvedValue(row);
    updateManyMock.mockResolvedValue({ count: 1 });
    const repo = new PrismaAutomationRepository();

    const result = await repo.update('org-1', 'auto-1', { enabled: true });

    expect(updateManyMock).toHaveBeenCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1' },
      data: { enabled: true },
    });
    expect(result.id).toBe('auto-1');
  });

  it('update com count 0 (corrida/troca de tenant) lança not found', async () => {
    findFirstMock.mockResolvedValue(row);
    updateManyMock.mockResolvedValue({ count: 0 });
    const repo = new PrismaAutomationRepository();

    await expect(repo.update('org-1', 'auto-1', { enabled: true })).rejects.toThrow(
      'Automation not found',
    );
  });

  it('update com expectedUpdatedAt inclui updatedAt na escrita atômica tenant-scoped', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    findFirstMock.mockResolvedValue({ ...row, updatedAt: expectedUpdatedAt });
    updateManyMock.mockResolvedValue({ count: 1 });
    const repo = new PrismaAutomationRepository();

    await repo.update('org-1', 'auto-1', { enabled: true }, { expectedUpdatedAt });

    expect(updateManyMock).toHaveBeenCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1', updatedAt: expectedUpdatedAt },
      data: { enabled: true },
    });
  });

  it('count 0 com expectedUpdatedAt e registro existente lança conflito 409, sem sobrescrever', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    findFirstMock.mockResolvedValue({ ...row, updatedAt: new Date('2026-08-01T00:01:00.000Z') });
    updateManyMock.mockResolvedValue({ count: 0 });
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.update('org-1', 'auto-1', { enabled: true }, { expectedUpdatedAt }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('delete usa deleteMany tenant-scoped e count 0 lança not found', async () => {
    findFirstMock.mockResolvedValue(row);
    deleteManyMock.mockResolvedValue({ count: 1 });
    const repo = new PrismaAutomationRepository();

    await repo.delete('org-1', 'auto-1');
    expect(deleteManyMock).toHaveBeenCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1' },
    });

    deleteManyMock.mockResolvedValue({ count: 0 });
    await expect(repo.delete('org-1', 'auto-1')).rejects.toThrow('Automation not found');
  });
});

describe('PrismaAutomationRepository — atomicidade regra+versão', () => {
  beforeEach(() => {
    findFirstMock.mockReset();
    updateManyMock.mockReset();
    deleteManyMock.mockReset();
    createMock.mockReset();
    versionCreateMock.mockReset();
    runInTransactionMock.mockReset();
    queryRawMock.mockReset();
  });

  const mutation = {
    snapshot: {
      name: 'Regra',
      enabled: false,
      trigger: 'Lead criado' as const,
      conditions: null,
      action: 'Notificar equipe' as const,
      actionConfig: {},
    },
    editedByUserId: 'user-1',
    editedByEmail: 'user@birthhub360.com.br',
    changeReason: 'update' as const,
  };

  it('updateWithVersion grava update guardado e versão na mesma transação tenant-scoped', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    findFirstMock.mockResolvedValue({ ...row, updatedAt: expectedUpdatedAt });
    updateManyMock.mockResolvedValue({ count: 1 });
    versionCreateMock.mockResolvedValue({ id: 'ver-1' });
    const repo = new PrismaAutomationRepository();

    await repo.updateWithVersion(
      'org-1',
      'auto-1',
      { enabled: true },
      { expectedUpdatedAt },
      mutation,
    );

    expect(runInTransactionMock).toHaveBeenCalledWith({ organizationId: 'org-1' });
    expect(updateManyMock).toHaveBeenCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1', updatedAt: expectedUpdatedAt },
      data: { enabled: true },
    });
    expect(versionCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        automationId: 'auto-1',
        organizationId: 'org-1',
        changeReason: 'update',
        editedByUserId: 'user-1',
      }),
    });
  });

  it('conflito 409 no updateWithVersion não grava versão', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    findFirstMock.mockResolvedValue({ ...row, updatedAt: new Date('2026-08-01T00:01:00.000Z') });
    updateManyMock.mockResolvedValue({ count: 0 });
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.updateWithVersion('org-1', 'auto-1', { enabled: true }, { expectedUpdatedAt }, mutation),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(versionCreateMock).not.toHaveBeenCalled();
  });

  it('expectedState trava a linha tenant-scoped e grava só se o estado pós-lock é o validado', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    queryRawMock.mockResolvedValue([{ id: 'auto-1' }]);
    findFirstMock.mockResolvedValue({ ...row, updatedAt: expectedUpdatedAt });
    updateManyMock.mockResolvedValue({ count: 1 });
    versionCreateMock.mockResolvedValue({ id: 'ver-1' });
    const repo = new PrismaAutomationRepository();

    await repo.updateWithVersion(
      'org-1',
      'auto-1',
      { enabled: true },
      { expectedUpdatedAt, expectedState: mutation.snapshot },
      mutation,
    );

    const [strings, id, organizationId] = queryRawMock.mock.calls[0] as [
      TemplateStringsArray,
      string,
      string,
    ];
    expect(strings.join('?')).toContain('FOR UPDATE');
    expect(id).toBe('auto-1');
    expect(organizationId).toBe('org-1');
    expect(updateManyMock).toHaveBeenCalledTimes(1);
    expect(versionCreateMock).toHaveBeenCalledTimes(1);
  });

  it('corrida após a releitura com mesmo updatedAt aborta 409 no lock, sem update nem versão', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    queryRawMock.mockResolvedValue([{ id: 'auto-1' }]);
    // Writer concorrente preservou o instante (mesmo ms), mas trocou a config
    // depois da releitura pós-dry-run: só a comparação sob lock enxerga.
    findFirstMock.mockResolvedValue({
      ...row,
      updatedAt: expectedUpdatedAt,
      actionConfig: { webhookUrl: 'https://exemplo.invalid/nao-validado' },
    });
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.updateWithVersion(
        'org-1',
        'auto-1',
        { enabled: true },
        { expectedUpdatedAt, expectedState: mutation.snapshot },
        mutation,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(updateManyMock).not.toHaveBeenCalled();
    expect(versionCreateMock).not.toHaveBeenCalled();
  });

  it('expectedState de outro tenant não trava nem grava (lock tenant-scoped vazio)', async () => {
    const expectedUpdatedAt = new Date('2026-08-01T00:00:00.000Z');
    queryRawMock.mockResolvedValue([]);
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.updateWithVersion(
        'org-2',
        'auto-1',
        { enabled: true },
        { expectedUpdatedAt, expectedState: mutation.snapshot },
        mutation,
      ),
    ).rejects.toThrow('Automation not found');
    expect(findFirstMock).not.toHaveBeenCalled();
    expect(updateManyMock).not.toHaveBeenCalled();
    expect(versionCreateMock).not.toHaveBeenCalled();
  });

  it('falha ao gravar versão após o update propaga dentro da mesma transação (rollback)', async () => {
    findFirstMock.mockResolvedValue(row);
    updateManyMock.mockResolvedValue({ count: 1 });
    versionCreateMock.mockRejectedValue(new Error('version down'));
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.updateWithVersion('org-1', 'auto-1', { enabled: true }, undefined, mutation),
    ).rejects.toThrow('version down');
    expect(runInTransactionMock).toHaveBeenCalledTimes(1);
    expect(updateManyMock).toHaveBeenCalledTimes(1);
  });

  it('createWithVersion cria regra desligada e versão create na mesma transação; falha da versão propaga', async () => {
    createMock.mockResolvedValue({ ...row, id: 'auto-2' });
    versionCreateMock.mockRejectedValue(new Error('version down'));
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.createWithVersion(
        'org-1',
        { name: 'Nova', trigger: 'Lead criado', action: 'Notificar equipe', actionConfig: {} },
        { ...mutation, changeReason: 'create' },
      ),
    ).rejects.toThrow('version down');
    expect(runInTransactionMock).toHaveBeenCalledWith({ organizationId: 'org-1' });
    expect(createMock).toHaveBeenCalledWith({
      data: expect.objectContaining({ organizationId: 'org-1', enabled: false }),
    });
    expect(versionCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        automationId: 'auto-2',
        organizationId: 'org-1',
        changeReason: 'create',
      }),
    });
  });

  it('create/createWithVersion forçam enabled=false mesmo se o chamador pedir true', async () => {
    createMock.mockResolvedValue(row);
    versionCreateMock.mockResolvedValue({ id: 'ver-1' });
    const repo = new PrismaAutomationRepository();
    const input = {
      name: 'Nova',
      enabled: true,
      trigger: 'Lead criado' as const,
      action: 'Notificar equipe' as const,
      actionConfig: {},
    };

    await repo.create('org-1', input);
    await repo.createWithVersion('org-1', input, { ...mutation, changeReason: 'create' });

    expect(createMock).toHaveBeenCalledTimes(2);
    for (const [call] of createMock.mock.calls) {
      expect(call).toEqual({
        data: expect.objectContaining({ organizationId: 'org-1', enabled: false }),
      });
    }
  });

  it('deleteWithVersion registra versão e remove na mesma transação; falha no delete propaga p/ rollback', async () => {
    findFirstMock.mockResolvedValue(row);
    versionCreateMock.mockResolvedValue({ id: 'ver-1' });
    deleteManyMock.mockResolvedValue({ count: 0 });
    const repo = new PrismaAutomationRepository();

    await expect(
      repo.deleteWithVersion('org-1', 'auto-1', { ...mutation, changeReason: 'delete' }),
    ).rejects.toThrow('Automation not found');
    expect(runInTransactionMock).toHaveBeenCalledWith({ organizationId: 'org-1' });
    expect(versionCreateMock).toHaveBeenCalledTimes(1);
    expect(deleteManyMock).toHaveBeenCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1' },
    });
  });
});
