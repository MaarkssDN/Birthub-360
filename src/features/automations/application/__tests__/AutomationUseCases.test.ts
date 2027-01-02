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
vi.mock('../../automation-versioning.service.js', () => ({
  automationVersioningService: {
    recordPriorState: (...args: unknown[]) => recordPriorStateMock(...args),
    buildTimeline: (...args: unknown[]) => buildTimelineMock(...args),
  },
}));

const dryRunAutomationMock = vi.fn();
vi.mock('../../automation-dry-run.service.js', () => ({
  dryRunAutomation: (...args: unknown[]) => dryRunAutomationMock(...args),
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
  };
  let useCases: AutomationUseCases;

  beforeEach(() => {
    recordPriorStateMock.mockReset();
    buildTimelineMock.mockReset();
    dryRunAutomationMock.mockReset();
    repository = {
      findById: vi.fn(),
      findAllWithFilters: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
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
    repository.create.mockResolvedValue(buildAutomation());

    await useCases.createAutomation('org-1', {
      name: 'Nova regra',
      trigger: 'Lead criado',
      action: 'Notificar equipe',
      actionConfig: {},
    });

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ name: 'Nova regra', enabled: false }),
    );
    expect(recordPriorStateMock).toHaveBeenCalledWith(
      'org-1',
      'auto-1',
      expect.objectContaining({ id: 'auto-1' }),
      { userId: null, email: null },
      'create',
    );
  });

  it('createAutomation força enabled=false mesmo se o cliente pedir true (G2)', async () => {
    repository.create.mockResolvedValue(buildAutomation({ enabled: false }));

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

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ enabled: false }),
    );
    expect(recordPriorStateMock).toHaveBeenCalledWith(
      'org-1',
      'auto-1',
      expect.anything(),
      { userId: 'user-9', email: 'gestor@birthhub360.com.br' },
      'create',
    );
  });

  it('createAutomation remove a regra e lança se a versão inicial falhar (G2/G3)', async () => {
    repository.create.mockResolvedValue(buildAutomation({ enabled: false }));
    recordPriorStateMock.mockRejectedValue(new Error('audit down'));

    await expect(
      useCases.createAutomation('org-1', {
        name: 'Nova regra',
        trigger: 'Lead criado',
        action: 'Notificar equipe',
        actionConfig: {},
      }),
    ).rejects.toThrow('audit down');
    expect(repository.delete).toHaveBeenCalledWith('org-1', 'auto-1');
  });

  it('createAutomation aceita o gatilho "Lead estagnado" com condição de operador numérico (regressão do Piloto 018)', async () => {
    // 'Lead estagnado' já era oferecido no formulário (`automations.api.ts`), já existia no enum
    // Prisma e já era disparado de verdade por dois jobs de fundo, mas faltava em
    // `AUTOMATION_TRIGGERS` — toda submissão com esse gatilho falhava aqui, no
    // `automationSchema.parse`, antes de chegar no repositório. Nenhum teste cobria esse caminho
    // contra o schema real (o teste de UI mocka o POST via MSW e não roda o Zod de verdade).
    repository.create.mockResolvedValue(buildAutomation({ trigger: 'Lead estagnado' }));

    await useCases.createAutomation('org-1', {
      name: 'Reengajar leads parados',
      trigger: 'Lead estagnado',
      action: 'Notificar equipe',
      conditions: { daysSinceLastInteraction: { gte: 3 } },
      actionConfig: {},
    });

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ trigger: 'Lead estagnado' }),
    );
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
    expect(repository.create).not.toHaveBeenCalled();
  });

  describe('updateAutomation', () => {
    it('devolve null quando o id não pertence à organização', async () => {
      repository.findById.mockResolvedValue(null);

      const result = await useCases.updateAutomation('org-1', 'auto-x', { enabled: false });

      expect(result).toBeNull();
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('registra o estado anterior como versão histórica antes de atualizar', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      repository.update.mockResolvedValue({ ...existing, enabled: false });

      await useCases.updateAutomation(
        'org-1',
        'auto-1',
        { enabled: false },
        { userId: 'user-1', email: 'user@birthhub360.com.br' },
      );

      expect(recordPriorStateMock).toHaveBeenCalledWith(
        'org-1',
        'auto-1',
        existing,
        { userId: 'user-1', email: 'user@birthhub360.com.br' },
        'update',
      );
      expect(repository.update).toHaveBeenCalledWith('org-1', 'auto-1', { enabled: false });
    });

    it('usa um actor anônimo quando nenhum ator é informado', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);
      repository.update.mockResolvedValue(existing);

      await useCases.updateAutomation('org-1', 'auto-1', { enabled: false });

      expect(recordPriorStateMock).toHaveBeenCalledWith(
        'org-1',
        'auto-1',
        existing,
        { userId: null, email: null },
        'update',
      );
    });
  });

  it('ativar sem confirmActivation lança e não grava nada (gate G2)', async () => {
    repository.findById.mockResolvedValue(buildAutomation({ enabled: false }));

    await expect(useCases.updateAutomation('org-1', 'auto-1', { enabled: true })).rejects.toThrow(
      'confirmação explícita',
    );
    expect(dryRunAutomationMock).not.toHaveBeenCalled();
    expect(recordPriorStateMock).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('ativar com confirmação roda dry-run antes e não vaza confirmActivation ao repo', async () => {
    const existing = buildAutomation({ enabled: false });
    repository.findById.mockResolvedValue(existing);
    dryRunAutomationMock.mockResolvedValue({ matched: 0 });
    repository.update.mockResolvedValue({ ...existing, enabled: true });

    await useCases.updateAutomation('org-1', 'auto-1', {
      enabled: true,
      confirmActivation: true,
    });

    expect(dryRunAutomationMock).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ id: 'auto-1', enabled: true }),
    );
    expect(repository.update).toHaveBeenCalledWith('org-1', 'auto-1', { enabled: true });
  });

  it('dry-run falhando aborta a ativação sem gravar (gate G2)', async () => {
    repository.findById.mockResolvedValue(buildAutomation({ enabled: false }));
    dryRunAutomationMock.mockRejectedValue(new Error('dry-run boom'));

    await expect(
      useCases.updateAutomation('org-1', 'auto-1', { enabled: true, confirmActivation: true }),
    ).rejects.toThrow('dry-run boom');
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('updateAutomation aborta sem atualizar se o registro de versão falhar (G3)', async () => {
    repository.findById.mockResolvedValue(buildAutomation());
    recordPriorStateMock.mockRejectedValue(new Error('audit down'));

    await expect(useCases.updateAutomation('org-1', 'auto-1', { enabled: false })).rejects.toThrow(
      'audit down',
    );
    expect(repository.update).not.toHaveBeenCalled();
  });

  describe('removeAutomation', () => {
    it('devolve false quando o id não pertence à organização', async () => {
      repository.findById.mockResolvedValue(null);

      const result = await useCases.removeAutomation('org-1', 'auto-x');

      expect(result).toBe(false);
      expect(recordPriorStateMock).not.toHaveBeenCalled();
      expect(repository.delete).not.toHaveBeenCalled();
    });

    it('registra o estado final como versão histórica (delete) antes de remover', async () => {
      const existing = buildAutomation();
      repository.findById.mockResolvedValue(existing);

      const result = await useCases.removeAutomation('org-1', 'auto-1');

      expect(result).toBe(true);
      expect(recordPriorStateMock).toHaveBeenCalledWith(
        'org-1',
        'auto-1',
        existing,
        { userId: null, email: null },
        'delete',
      );
      expect(repository.delete).toHaveBeenCalledWith('org-1', 'auto-1');
    });

    it('aborta sem remover se o registro de versão falhar (G3)', async () => {
      repository.findById.mockResolvedValue(buildAutomation());
      recordPriorStateMock.mockRejectedValue(new Error('audit down'));

      await expect(useCases.removeAutomation('org-1', 'auto-1')).rejects.toThrow('audit down');
      expect(repository.delete).not.toHaveBeenCalled();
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
