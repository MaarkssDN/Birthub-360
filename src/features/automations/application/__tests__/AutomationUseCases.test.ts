import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Automation, AutomationRepository } from '../../domain/Automation.js';

/**
 * `AutomationUseCases` nunca tinha teste unitário próprio (as rotas de automação são cobertas
 * indiretamente por `tests/unit/features/automations-ui.test.tsx` e pelos testes de
 * `automation.engine.ts`/`automation-dry-run.service.ts`, mas não este arquivo). Cobre aqui o
 * contrato de tenant (`null`/`false` quando o id não pertence à organização) e a integração com
 * `automationVersioningService`/`dryRunAutomation`, ambos mockados — sem repositório real.
 */

const recordPriorStateMock = vi.fn();
const buildTimelineMock = vi.fn();
const archiveHistoryBeforeDeleteMock = vi.fn();
vi.mock('../../automation-versioning.service.js', () => ({
  automationVersioningService: {
    recordPriorState: (...args: unknown[]) => recordPriorStateMock(...args),
    buildTimeline: (...args: unknown[]) => buildTimelineMock(...args),
    archiveHistoryBeforeDelete: (...args: unknown[]) => archiveHistoryBeforeDeleteMock(...args),
  },
}));

const dryRunAutomationMock = vi.fn();
const historyListMock = vi.fn();
vi.mock('../../automation-dry-run.service.js', () => ({
  dryRunAutomation: (...args: unknown[]) => dryRunAutomationMock(...args),
}));
vi.mock('../../automation-history.service.js', () => ({
  automationHistoryService: {
    list: (...args: unknown[]) => historyListMock(...args),
  },
}));

import { AutomationUseCases } from '../AutomationUseCases.js';

function buildAutomation(overrides: Partial<Automation> = {}): Automation {
  return {
    id: 'auto-1',
    name: 'Notificar time de vendas',
    enabled: true,
    trigger: 'Lead criado',
    conditions: null,
    action: 'Notificar equipe',
    actionConfig: {},
    lastRunAt: null,
    runCount: 0,
    organizationId: 'org-1',
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('AutomationUseCases', () => {
  let repository: {
    findById: ReturnType<typeof vi.fn>;
    findAllWithFilters: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    createWithVersion: ReturnType<typeof vi.fn>;
    updateWithVersion: ReturnType<typeof vi.fn>;
    deleteWithVersion: ReturnType<typeof vi.fn>;
  };
  let useCases: AutomationUseCases;

  beforeEach(() => {
    recordPriorStateMock.mockReset();
    buildTimelineMock.mockReset();
    archiveHistoryBeforeDeleteMock.mockReset().mockResolvedValue(undefined);
    dryRunAutomationMock.mockReset();
    historyListMock.mockReset();
    repository = {
      findById: vi.fn(),
      findAllWithFilters: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      createWithVersion: vi.fn(),
      updateWithVersion: vi.fn(),
      deleteWithVersion: vi.fn(),
    };
    useCases = new AutomationUseCases(repository as unknown as AutomationRepository);
  });

  it('listAutomations delega para findAllWithFilters e devolve só data', async () => {
    repository.findAllWithFilters.mockResolvedValue({
      data: [buildAutomation()],
      meta: { total: 1 },
    });

    const result = await useCases.listAutomations('org-1');

    expect(result).toEqual([buildAutomation()]);
    expect(repository.findAllWithFilters).toHaveBeenCalledWith('org-1', undefined, 1, 50);
  });

  it('createAutomation valida o input com o schema antes de criar', async () => {
    repository.createWithVersion.mockResolvedValue(buildAutomation());

    await useCases.createAutomation('org-1', {
      name: 'Nova regra',
      trigger: 'Lead criado',
      action: 'Notificar equipe',
      actionConfig: {},
    });

    expect(repository.createWithVersion).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ name: 'Nova regra', enabled: false }),
      { editedByUserId: null, editedByEmail: null, changeReason: 'create' },
    );
    expect(recordPriorStateMock).not.toHaveBeenCalled();
  });

  it('createAutomation força enabled=false mesmo se o cliente pedir true (G2)', async () => {
    repository.createWithVersion.mockResolvedValue(buildAutomation({ enabled: false }));

    await useCases.createAutomation(
      'org-1',
      {
        name: 'Regra externa',
        enabled: true,
        trigger: 'Lead criado',
        action: 'Ligar via SDR de Voz',
        actionConfig: {},
      },
      { userId: 'user-9', email: 'gestor@birthhub360.com.br' },
    );

    expect(repository.createWithVersion).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ enabled: false }),
      {
        editedByUserId: 'user-9',
        editedByEmail: 'gestor@birthhub360.com.br',
        changeReason: 'create',
      },
    );
  });

  it('createAutomation propaga falha da transação regra+versão sem compensação (G2/G3)', async () => {
    repository.createWithVersion.mockRejectedValue(new Error('audit down'));

    await expect(
      useCases.createAutomation('org-1', {
        name: 'Nova regra',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        actionConfig: {},
      }),
    ).rejects.toThrow('audit down');
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('createAutomation aceita o gatilho "Lead estagnado" com condição de operador numérico (regressão do Piloto 018)', async () => {
    // 'Lead estagnado' já era oferecido no formulário (`automations.api.ts`), já existia no enum
    // Prisma e já era disparado de verdade por dois jobs de fundo, mas faltava em
    // `AUTOMATION_TRIGGERS` — toda submissão com esse gatilho falhava aqui, no
    // `automationSchema.parse`, antes de chegar no repositório. Nenhum teste cobria esse caminho
    // contra o schema real (o teste de UI mocka o POST via MSW e não roda o Zod de verdade).
    repository.createWithVersion.mockResolvedValue(buildAutomation({ trigger: 'Lead estagnado' }));

    await useCases.createAutomation('org-1', {
      name: 'Reengajar leads parados',
      trigger: 'Lead estagnado',
      action: 'Notificar equipe',
      conditions: { daysSinceLastInteraction: { gte: 3 } },
      actionConfig: {},
    });

    expect(repository.createWithVersion).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ trigger: 'Lead estagnado' }),
      expect.objectContaining({ changeReason: 'create' }),
    );
  });

  it('createAutomation rejeita conditions acima do teto de 20 chaves sem gravar (G5)', async () => {
    const conditions = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`campo${i}`, 'x']));
    await expect(
      useCases.createAutomation('org-1', {
        name: 'Regra gigante',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        conditions,
        actionConfig: {},
      }),
    ).rejects.toThrow();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('createAutomation rejeita conditions malformadas e actionConfig fora do schema/teto sem gravar (G5)', async () => {
    await expect(
      useCases.createAutomation('org-1', {
        name: 'Regra malformada',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        conditions: 'lixo' as never,
        actionConfig: {},
      }),
    ).rejects.toThrow();
    await expect(
      useCases.createAutomation('org-1', {
        name: 'Config gigante',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        actionConfig: { body: 'x'.repeat(2001) },
      }),
    ).rejects.toThrow();
    await expect(
      useCases.createAutomation('org-1', {
        name: 'Config desconhecida',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        actionConfig: { chaveInventada: 'x' },
      }),
    ).rejects.toThrow();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('createAutomation rejeita nome vazio', async () => {
    await expect(
      useCases.createAutomation('org-1', {
        name: '',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        actionConfig: {},
      }),
    ).rejects.toThrow();
    expect(repository.createWithVersion).not.toHaveBeenCalled();
  });

  describe('updateAutomation', () => {
    it('devolve null quando o id não pertence à organização', async () => {
      repository.findById.mockResolvedValue(null);

      const result = await useCases.updateAutomation('org-1', 'auto-x', { enabled: false });

      expect(result).toBeNull();
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.updateWithVersion).not.toHaveBeenCalled();
    });

    it('rejeita update com conditions acima do teto sem gravar nem versionar (G5)', async () => {
      repository.findById.mockResolvedValue(buildAutomation());
      const conditions = Object.fromEntries(
        Array.from({ length: 21 }, (_, i) => [`campo${i}`, 'x']),
      );
      await expect(useCases.updateAutomation('org-1', 'auto-1', { conditions })).rejects.toThrow();
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('registra o estado anterior como versão histórica antes de atualizar', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      repository.updateWithVersion.mockResolvedValue({ ...existing, enabled: false });

      await useCases.updateAutomation(
        'org-1',
        'auto-1',
        { enabled: false, expectedUpdatedAt: '2026-08-01T00:00:00.000Z' },
        { userId: 'user-1', email: 'user@birthhub360.com.br' },
      );

      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.updateWithVersion).toHaveBeenCalledWith(
        'org-1',
        'auto-1',
        { enabled: false },
        { expectedUpdatedAt: existing.updatedAt },
        {
          snapshot: existing,
          editedByUserId: 'user-1',
          editedByEmail: 'user@birthhub360.com.br',
          changeReason: 'update',
        },
      );
    });

    it('conflito otimista: expectedUpdatedAt divergente falha 409 sem versão histórica nem update', async () => {
      repository.findById.mockResolvedValue(buildAutomation());

      await expect(
        useCases.updateAutomation('org-1', 'auto-1', {
          enabled: false,
          expectedUpdatedAt: '2026-07-31T23:59:59.000Z',
        }),
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(dryRunAutomationMock).not.toHaveBeenCalled();
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.updateWithVersion).not.toHaveBeenCalled();
    });

    it('expectedUpdatedAt inválido falha 400 sem gravar', async () => {
      repository.findById.mockResolvedValue(buildAutomation());

      await expect(
        useCases.updateAutomation('org-1', 'auto-1', {
          enabled: false,
          expectedUpdatedAt: 'não-é-data',
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.updateWithVersion).not.toHaveBeenCalled();
    });

    it('sem expectedUpdatedAt falha 400 explícito sem gravar (legado last-write-wins fechado)', async () => {
      repository.findById.mockResolvedValue(buildAutomation());

      await expect(
        useCases.updateAutomation('org-1', 'auto-1', { enabled: false }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(dryRunAutomationMock).not.toHaveBeenCalled();
      expect(repository.updateWithVersion).not.toHaveBeenCalled();
    });

    it('expectedUpdatedAt correto atualiza com guarda atômica e sem vazar o campo ao patch', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      repository.updateWithVersion.mockResolvedValue({ ...existing, name: 'Novo nome' });

      await useCases.updateAutomation('org-1', 'auto-1', {
        name: 'Novo nome',
        expectedUpdatedAt: existing.updatedAt.toISOString(),
      });

      expect(repository.updateWithVersion).toHaveBeenCalledWith(
        'org-1',
        'auto-1',
        { name: 'Novo nome' },
        { expectedUpdatedAt: existing.updatedAt },
        expect.objectContaining({ snapshot: existing, changeReason: 'update' }),
      );
    });

    it('usa um actor anônimo quando nenhum ator é informado', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      repository.updateWithVersion.mockResolvedValue(existing);

      await useCases.updateAutomation('org-1', 'auto-1', {
        enabled: false,
        expectedUpdatedAt: '2026-08-01T00:00:00.000Z',
      });

      expect(repository.updateWithVersion).toHaveBeenCalledWith(
        'org-1',
        'auto-1',
        { enabled: false },
        { expectedUpdatedAt: existing.updatedAt },
        expect.objectContaining({
          editedByUserId: null,
          editedByEmail: null,
          changeReason: 'update',
        }),
      );
    });
  });

  it('ativar sem confirmActivation lança e não grava nada (gate G2)', async () => {
    repository.findById.mockResolvedValue(buildAutomation({ enabled: false }));

    await expect(
      useCases.updateAutomation('org-1', 'auto-1', {
        enabled: true,
        expectedUpdatedAt: '2026-08-01T00:00:00.000Z',
      }),
    ).rejects.toThrow('confirmação explícita');
    expect(dryRunAutomationMock).not.toHaveBeenCalled();
    expect(recordPriorStateMock).not.toHaveBeenCalled();
    expect(repository.updateWithVersion).not.toHaveBeenCalled();
  });

  it('ativar com confirmação roda dry-run antes e não vaza confirmActivation ao repo', async () => {
    const existing = buildAutomation({ enabled: false });
    repository.findById.mockResolvedValue(existing);
    dryRunAutomationMock.mockResolvedValue({ matched: 0 });
    repository.updateWithVersion.mockResolvedValue({ ...existing, enabled: true });

    await useCases.updateAutomation('org-1', 'auto-1', {
      enabled: true,
      confirmActivation: true,
      expectedUpdatedAt: '2026-08-01T00:00:00.000Z',
    });

    expect(dryRunAutomationMock).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ id: 'auto-1', enabled: true }),
    );
    expect(repository.updateWithVersion).toHaveBeenCalledWith(
      'org-1',
      'auto-1',
      { enabled: true },
      {
        expectedUpdatedAt: existing.updatedAt,
        expectedState: {
          name: existing.name,
          enabled: existing.enabled,
          trigger: existing.trigger,
          conditions: existing.conditions,
          action: existing.action,
          actionConfig: existing.actionConfig,
        },
      },
      expect.objectContaining({ changeReason: 'update' }),
    );
  });

  it('edição durante o dry-run aborta a ativação com 409 sem gravar (TOCTOU)', async () => {
    const existing = buildAutomation({ enabled: false });
    // Mesmo updatedAt (granularidade de ms / writer que preserva o instante):
    // a guarda otimista sozinha não pegaria a troca de actionConfig.
    const editedDuringDryRun = {
      ...existing,
      actionConfig: { webhookUrl: 'https://exemplo.invalid/nao-validado' },
    };
    repository.findById.mockResolvedValueOnce(existing).mockResolvedValueOnce(editedDuringDryRun);
    dryRunAutomationMock.mockResolvedValue({ matched: 0 });

    await expect(
      useCases.updateAutomation('org-1', 'auto-1', {
        enabled: true,
        confirmActivation: true,
        expectedUpdatedAt: '2026-08-01T00:00:00.000Z',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(dryRunAutomationMock).toHaveBeenCalledTimes(1);
    expect(repository.updateWithVersion).not.toHaveBeenCalled();
  });

  it('dry-run falhando aborta a ativação sem gravar (gate G2)', async () => {
    repository.findById.mockResolvedValue(buildAutomation({ enabled: false }));
    dryRunAutomationMock.mockRejectedValue(new Error('dry-run boom'));

    await expect(
      useCases.updateAutomation('org-1', 'auto-1', {
        enabled: true,
        confirmActivation: true,
        expectedUpdatedAt: '2026-08-01T00:00:00.000Z',
      }),
    ).rejects.toThrow('dry-run boom');
    expect(repository.updateWithVersion).not.toHaveBeenCalled();
  });

  it('updateAutomation propaga falha da transação regra+versão (G3)', async () => {
    repository.findById.mockResolvedValue(buildAutomation());
    repository.updateWithVersion.mockRejectedValue(new Error('audit down'));

    await expect(
      useCases.updateAutomation('org-1', 'auto-1', {
        enabled: false,
        expectedUpdatedAt: '2026-08-01T00:00:00.000Z',
      }),
    ).rejects.toThrow('audit down');
    expect(repository.updateWithVersion).toHaveBeenCalledTimes(1);
  });

  describe('removeAutomation', () => {
    it('devolve false quando o id não pertence à organização', async () => {
      repository.findById.mockResolvedValue(null);

      const result = await useCases.removeAutomation('org-1', 'auto-x');

      expect(result).toBe(false);
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.deleteWithVersion).not.toHaveBeenCalled();
    });

    it('remove e registra versão delete na mesma transação', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);

      const result = await useCases.removeAutomation('org-1', 'auto-1');

      expect(result).toBe(true);
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.deleteWithVersion).toHaveBeenCalledWith('org-1', 'auto-1', {
        snapshot: existing,
        editedByUserId: null,
        editedByEmail: null,
        changeReason: 'delete',
      });
    });

    it('propaga falha da transação regra+versão no delete (G3)', async () => {
      repository.findById.mockResolvedValue(buildAutomation());
      repository.deleteWithVersion.mockRejectedValue(new Error('audit down'));

      await expect(useCases.removeAutomation('org-1', 'auto-1')).rejects.toThrow('audit down');
      expect(repository.delete).not.toHaveBeenCalled();
    });

    it('arquiva o histórico (G1 cascade) antes do delete físico', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      const order: string[] = [];
      archiveHistoryBeforeDeleteMock.mockImplementation(async () => {
        order.push('archive');
      });
      repository.deleteWithVersion.mockImplementation(async () => {
        order.push('delete');
        return existing;
      });

      const result = await useCases.removeAutomation('org-1', 'auto-1', {
        userId: 'user-1',
        email: 'a@birthhub360.com.br',
      });

      expect(result).toBe(true);
      expect(archiveHistoryBeforeDeleteMock).toHaveBeenCalledWith('org-1', existing, {
        userId: 'user-1',
        email: 'a@birthhub360.com.br',
      });
      expect(order).toEqual(['archive', 'delete']);
    });

    it('falha ao arquivar histórico bloqueia o delete (fail-closed, nada some)', async () => {
      repository.findById.mockResolvedValue(buildAutomation());
      archiveHistoryBeforeDeleteMock.mockRejectedValue(new Error('audit indisponível'));

      await expect(useCases.removeAutomation('org-1', 'auto-1')).rejects.toThrow(
        'audit indisponível',
      );
      expect(repository.deleteWithVersion).not.toHaveBeenCalled();
      expect(repository.delete).not.toHaveBeenCalled();
    });
  });

  describe('listExecutionHistory', () => {
    it('devolve null sem consultar histórico quando id é de outro tenant', async () => {
      repository.findById.mockResolvedValue(null);
      const result = await useCases.listExecutionHistory('org-1', 'auto-x');
      expect(result).toBeNull();
      expect(historyListMock).not.toHaveBeenCalled();
    });

    it('devolve histórico tenant-scoped da regra', async () => {
      repository.findById.mockResolvedValue(buildAutomation());
      historyListMock.mockResolvedValue([
        { status: 'skipped_circuit_open', reason: 'circuit_open' },
        { status: 'skipped_rate_limited', reason: 'rate_limited' },
      ]);
      const result = await useCases.listExecutionHistory('org-1', 'auto-1', 10);
      expect(result).toEqual([
        { status: 'skipped_circuit_open', reason: 'circuit_open' },
        { status: 'skipped_rate_limited', reason: 'rate_limited' },
      ]);
      expect(historyListMock).toHaveBeenCalledWith('org-1', 'auto-1', 10);
    });
  });

  describe('listVersions', () => {
    it('devolve null quando o id não pertence à organização', async () => {
      repository.findById.mockResolvedValue(null);

      const result = await useCases.listVersions('org-1', 'auto-x');

      expect(result).toBeNull();
      expect(buildTimelineMock).not.toHaveBeenCalled();
    });

    it('delega para automationVersioningService.buildTimeline', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      const timeline = {
        automationId: 'auto-1',
        current: existing,
        currentUpdatedAt: existing.updatedAt.toISOString(),
        history: [],
      };
      buildTimelineMock.mockResolvedValue(timeline);

      const result = await useCases.listVersions('org-1', 'auto-1');

      expect(result).toBe(timeline);
      expect(buildTimelineMock).toHaveBeenCalledWith('org-1', existing);
    });
  });

  describe('dryRun', () => {
    it('devolve null quando o id não pertence à organização', async () => {
      repository.findById.mockResolvedValue(null);

      const result = await useCases.dryRun('org-1', 'auto-x');

      expect(result).toBeNull();
      expect(dryRunAutomationMock).not.toHaveBeenCalled();
    });

    it('delega para dryRunAutomation com as options recebidas', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      dryRunAutomationMock.mockResolvedValue({ automationId: 'auto-1', sampleSize: 0 });

      const result = await useCases.dryRun('org-1', 'auto-1', { limit: 10 });

      expect(result).toEqual({ automationId: 'auto-1', sampleSize: 0 });
      expect(dryRunAutomationMock).toHaveBeenCalledWith('org-1', existing, { limit: 10 });
    });
  });
});
