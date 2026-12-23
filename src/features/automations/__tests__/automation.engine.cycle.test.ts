import { beforeEach, describe, expect, it, vi } from 'vitest';

// Dex (Onda 1): gatilho cíclico A→B→A deve ser abortado na 2ª iteração com alerta no log.
// A ação da automação reentra em `handle()` (como faria um efeito colateral real que emite
// outro evento), dentro do mesmo fluxo assíncrono.

const mocks = vi.hoisted(() => ({
  automationFindMany: vi.fn(),
  automationUpdate: vi.fn(),
  historyRecord: vi.fn(),
  notificationCreate: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    automation: {
      findMany: mocks.automationFindMany,
      findFirst: vi.fn(async ({ where }: any) => ({
        id: where.id,
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      })),
      update: mocks.automationUpdate,
      updateMany: mocks.automationUpdate,
    },
  },
}));
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: mocks.loggerError },
}));
vi.mock('@/features/notifications/notification.service', () => ({
  notificationService: { create: mocks.notificationCreate },
}));
vi.mock('@/features/automations/automation-history.service', () => ({
  automationHistoryService: { record: mocks.historyRecord },
}));
vi.mock('@/features/automations/automation-idempotency.service', () => ({
  buildAutomationClaimToken: vi.fn(() => 'tok'),
  buildTriggerIdempotencyKey: vi.fn(() => 'k'),
  claimAutomationTrigger: vi.fn(async () => 'claimed'),
  releaseAutomationTrigger: vi.fn(async () => undefined),
  releaseAutomationTriggerClaim: vi.fn(async () => 'released'),
}));

import { type AutomationEvent, automationEngine } from '../automation.engine.js';

const event: AutomationEvent = {
  organizationId: 'org-1',
  trigger: 'Lead criado',
  entity: 'Lead',
  entityId: 'lead-1',
  data: {},
};

const automation = (id: string) => ({
  id,
  organizationId: 'org-1',
  name: id,
  enabled: true,
  trigger: 'Lead_Criado',
  conditions: null,
  action: 'Notificar_Equipe',
  actionConfig: { channel: 'in_app' },
  updatedAt: new Date('2026-08-01T00:00:00.000Z'),
});

describe('AutomationEngine — detecção de ciclos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.notificationCreate.mockReset();
    // Telemetria (ac615095) desestrutura { count } do updateMany guardado por updatedAt.
    mocks.automationUpdate.mockResolvedValue({ count: 1 });
  });

  it('aborta a reentrada da mesma automação (A→B→A) na 2ª iteração e registra alerta', async () => {
    mocks.automationFindMany.mockResolvedValue([automation('A'), automation('B')]);
    let depth = 0;
    mocks.notificationCreate.mockImplementation(async () => {
      // Cada ação "emite" um novo evento, realimentando o motor.
      if (depth++ < 10) await automationEngine.handle(event);
    });

    await automationEngine.handle(event);

    // Fluxo esperado: A→(B aninhado), depois B→(A aninhado) = 4 execuções; toda reentrada na própria
    // cadeia é abortada. Valor exato detecta tanto recursão sem guarda quanto bloqueio excessivo.
    expect(mocks.notificationCreate.mock.calls.length).toBe(4);
    expect(mocks.loggerError).toHaveBeenCalledWith(
      expect.objectContaining({ automationId: 'A', chain: ['A', 'B', 'A'] }),
      expect.stringContaining('Ciclo de automação detectado'),
    );
    // Não-execução por ciclo também persiste no histórico (G4), com a cadeia no motivo.
    const skips = mocks.historyRecord.mock.calls
      .map((call) => call[0])
      .filter((input) => input.status === 'skipped_cycle');
    expect(skips.length).toBeGreaterThan(0);
    expect(skips[0].automationId).toBe('A');
    expect(skips.some((skip) => skip.reason.includes('A→B→A'))).toBe(true);
  });

  it('não confunde execuções independentes em sequência com ciclo', async () => {
    mocks.automationFindMany.mockResolvedValue([automation('A')]);
    await automationEngine.handle(event);
    await automationEngine.handle(event);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(2);
    expect(mocks.loggerError).not.toHaveBeenCalled();
    // Telemetria de cada execução preserva o updatedAt lido (guarda tenant/id/updatedAt).
    expect(mocks.automationUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.automationUpdate).toHaveBeenCalledWith({
      where: {
        id: 'A',
        organizationId: 'org-1',
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      },
      data: {
        lastRunAt: expect.any(Date),
        runCount: { increment: 1 },
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      },
    });
  });
});
