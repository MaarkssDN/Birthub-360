import client from 'prom-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Regressão H70: a recuperação de intents de compensação só rodava de forma
 * oportunística nas leituras de report/intelligence. Organização sem tráfego
 * mantinha órfão/marcador indefinidamente. O sweep do worker precisa:
 * (1) descobrir organizações sob bypass permitido (Organization);
 * (2) drenar cada tenant dentro do contexto real, sem bypass em AuditLog;
 * (3) respeitar throttle/backoff do serviço (nunca force);
 * (4) seguir drenando backlog em rodadas limitadas;
 * (5) isolar falha de uma organização das demais.
 */

vi.mock('../../../../../src/lib/queue/redis.js', () => ({ connection: {} }));

const organizationFindMany = vi.fn();
vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: (...args: unknown[]) => organizationFindMany(...args) },
  },
}));

const recoverExpiredCompensationIntents = vi.fn();
const claimCompensationIntentFullSweep = vi.fn();
const claimDueCompensationIntentOrganizations = vi.fn();
const forgetCompensationIntentOrganization = vi.fn();
const registerCompensationIntentOrganization = vi.fn();
vi.mock(
  '../../../../../src/features/intelligence/services/compensation-intent.service.js',
  () => ({
    recoverExpiredCompensationIntents: (...args: unknown[]) =>
      recoverExpiredCompensationIntents(...args),
    claimCompensationIntentFullSweep: (...args: unknown[]) =>
      claimCompensationIntentFullSweep(...args),
    claimDueCompensationIntentOrganizations: (...args: unknown[]) =>
      claimDueCompensationIntentOrganizations(...args),
    forgetCompensationIntentOrganization: (...args: unknown[]) =>
      forgetCompensationIntentOrganization(...args),
    registerCompensationIntentOrganization: (...args: unknown[]) =>
      registerCompensationIntentOrganization(...args),
  }),
);

import { requestContext } from '../../../../../src/lib/async-context';
import { runCompensationIntentRecoverySweep } from '../../../../../src/features/intelligence/jobs/compensationIntentRecovery.worker';

function recoveryResult(overrides: Record<string, unknown> = {}) {
  return {
    recoveredOrphans: 0,
    confirmedCleaned: 0,
    quarantined: 0,
    quarantinePurged: 0,
    pendingScanned: 0,
    confirmedScanned: 0,
    backlogRemaining: false,
    throttled: false,
    failed: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Default: varredura completa devida (fallback horário) — comportamento
  // histórico dos testes abaixo.
  claimCompensationIntentFullSweep.mockResolvedValue(true);
  claimDueCompensationIntentOrganizations.mockResolvedValue([]);
  forgetCompensationIntentOrganization.mockResolvedValue(undefined);
  registerCompensationIntentOrganization.mockResolvedValue(undefined);
});

describe('runCompensationIntentRecoverySweep', () => {
  it('descobre organizações sob bypass e drena cada tenant com contexto real, sem force', async () => {
    organizationFindMany.mockImplementation(async () => {
      expect(requestContext.getStore()?.bypassRls).toBe(true);
      expect(requestContext.getStore()?.tenantId).toBeUndefined();
      return [{ id: 'org-a' }, { id: 'org-b' }];
    });
    recoverExpiredCompensationIntents.mockImplementation(async (organizationId: string) => {
      expect(requestContext.getStore()?.tenantId).toBe(organizationId);
      expect(requestContext.getStore()?.bypassRls).toBeUndefined();
      return organizationId === 'org-a'
        ? recoveryResult({ recoveredOrphans: 2, pendingScanned: 2, confirmedCleaned: 3 })
        : recoveryResult({ throttled: true });
    });

    const result = await runCompensationIntentRecoverySweep({ sleep: vi.fn(async () => {}) });

    expect(recoverExpiredCompensationIntents).toHaveBeenCalledTimes(2);
    expect(recoverExpiredCompensationIntents).toHaveBeenCalledWith('org-a');
    expect(recoverExpiredCompensationIntents).toHaveBeenCalledWith('org-b');
    expect(result).toMatchObject({
      organizationsProcessed: 2,
      organizationsThrottled: 1,
      organizationsFailed: 0,
      backlogOrganizations: 0,
      recoveredOrphans: 2,
      confirmedCleaned: 3,
      pendingScanned: 2,
    });
  });

  it('segue drenando backlog após a janela curta, sem revisitar organização sem backlog', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-a' }, { id: 'org-b' }]);
    recoverExpiredCompensationIntents
      .mockResolvedValueOnce(
        recoveryResult({ recoveredOrphans: 20, pendingScanned: 20, backlogRemaining: true }),
      )
      .mockResolvedValueOnce(recoveryResult({ recoveredOrphans: 1, pendingScanned: 1 }))
      .mockResolvedValueOnce(recoveryResult({ recoveredOrphans: 4, pendingScanned: 4 }));
    const sleep = vi.fn(async () => {});

    const result = await runCompensationIntentRecoverySweep({ sleep });

    expect(recoverExpiredCompensationIntents.mock.calls.map(([org]) => org)).toEqual([
      'org-a',
      'org-b',
      'org-a',
    ]);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(5_100);
    expect(result.recoveredOrphans).toBe(25);
    expect(result.backlogOrganizations).toBe(0);
  });

  it('limita as rodadas extras de backlog e reporta o restante', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-a' }]);
    recoverExpiredCompensationIntents.mockResolvedValue(
      recoveryResult({ recoveredOrphans: 20, pendingScanned: 20, backlogRemaining: true }),
    );
    const sleep = vi.fn(async () => {});

    const result = await runCompensationIntentRecoverySweep({ sleep, maxBacklogRounds: 2 });

    expect(recoverExpiredCompensationIntents).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(result.backlogOrganizations).toBe(1);
  });

  it('falha inesperada de uma organização não impede a drenagem das demais', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-falha' }, { id: 'org-b' }]);
    recoverExpiredCompensationIntents
      .mockRejectedValueOnce(new Error('timeout de banco'))
      .mockResolvedValueOnce(recoveryResult({ recoveredOrphans: 1, pendingScanned: 1 }));

    const result = await runCompensationIntentRecoverySweep({ sleep: vi.fn(async () => {}) });

    expect(result.organizationsProcessed).toBe(2);
    expect(result.organizationsFailed).toBe(1);
    expect(result.recoveredOrphans).toBe(1);
  });

  it('nenhuma organização: não chama a recuperação e reporta zero', async () => {
    organizationFindMany.mockResolvedValue([]);

    const result = await runCompensationIntentRecoverySweep();

    expect(recoverExpiredCompensationIntents).not.toHaveBeenCalled();
    expect(result.organizationsProcessed).toBe(0);
    expect(result.recoveredOrphans).toBe(0);
  });

  it('escala: fora da varredura completa só varre organizações registradas vencidas, sem listar todas', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations.mockResolvedValue([
      { organizationId: 'org-devida', dueAt: 1_000 },
    ]);
    recoverExpiredCompensationIntents.mockResolvedValue(
      recoveryResult({ recoveredOrphans: 1, pendingScanned: 1 }),
    );

    const result = await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
    });

    expect(organizationFindMany).not.toHaveBeenCalled();
    expect(claimDueCompensationIntentOrganizations).toHaveBeenCalledWith(2_000, 200);
    expect(recoverExpiredCompensationIntents).toHaveBeenCalledTimes(1);
    expect(recoverExpiredCompensationIntents).toHaveBeenCalledWith('org-devida');
    // Limpa: sai do registro (score observado, sem apagar registro novo).
    expect(forgetCompensationIntentOrganization).toHaveBeenCalledWith('org-devida', 1_000);
    expect(result.fullSweep).toBe(false);
    expect(result.organizationsProcessed).toBe(1);
  });

  it('escala: organização vencida com backlog/falha/throttle permanece registrada p/ próximo tick', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations.mockResolvedValue([
      { organizationId: 'org-backlog', dueAt: 1_000 },
      { organizationId: 'org-throttled', dueAt: 1_000 },
    ]);
    recoverExpiredCompensationIntents.mockImplementation(async (organizationId: string) =>
      organizationId === 'org-backlog'
        ? recoveryResult({ backlogRemaining: true, failed: true })
        : recoveryResult({ throttled: true }),
    );

    await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
      maxBacklogRounds: 0,
    });

    expect(forgetCompensationIntentOrganization).not.toHaveBeenCalled();
    // Claim avançou o score p/ lease; suja volta vencida em `now`, atrás
    // das vencidas ainda não reivindicadas (scores <= now) — sem famintar.
    expect(registerCompensationIntentOrganization).toHaveBeenCalledWith('org-backlog', 2_000);
    expect(registerCompensationIntentOrganization).toHaveBeenCalledWith('org-throttled', 2_000);
  });

  it('lote: tick drena lotes vencidos seguintes sem esperar o próximo tick', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations
      .mockResolvedValueOnce([
        { organizationId: 'org-a', dueAt: 10_000 },
        { organizationId: 'org-b', dueAt: 10_000 },
      ])
      .mockResolvedValueOnce([
        { organizationId: 'org-c', dueAt: 10_000 },
        { organizationId: 'org-d', dueAt: 10_000 },
      ])
      .mockResolvedValueOnce([{ organizationId: 'org-e', dueAt: 10_000 }]);
    recoverExpiredCompensationIntents.mockResolvedValue(recoveryResult());

    const result = await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
      dueBatchLimit: 2,
      maxDueBatches: 3,
    });

    expect(claimDueCompensationIntentOrganizations).toHaveBeenCalledTimes(3);
    expect(recoverExpiredCompensationIntents.mock.calls.map(([org]) => org)).toEqual([
      'org-a',
      'org-b',
      'org-c',
      'org-d',
      'org-e',
    ]);
    expect(result.organizationsProcessed).toBe(5);
    expect(result.dueBatches).toBe(3);
    expect(result.dueBatchCapReached).toBe(false);
    // Manutenção só no fim: suja/limpa reivindicada segue no lease durante
    // os claims seguintes e não é reivindicada de novo no mesmo tick.
    expect(forgetCompensationIntentOrganization).toHaveBeenCalledTimes(5);
  });

  it('lote: teto de lotes por tick limita a drenagem e declara o restante provável', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations.mockResolvedValue([
      { organizationId: 'org-a', dueAt: 10_000 },
      { organizationId: 'org-b', dueAt: 10_000 },
    ]);
    recoverExpiredCompensationIntents.mockResolvedValue(recoveryResult());

    const result = await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
      dueBatchLimit: 2,
      maxDueBatches: 2,
    });

    expect(claimDueCompensationIntentOrganizations).toHaveBeenCalledTimes(2);
    expect(result.organizationsProcessed).toBe(4);
    expect(result.dueBatches).toBe(2);
    expect(result.dueBatchCapReached).toBe(true);
  });

  it('lote: orçamento de tempo esgotado não reivindica outro lote no mesmo tick', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations.mockResolvedValue([
      { organizationId: 'org-a', dueAt: 10_000 },
    ]);
    recoverExpiredCompensationIntents.mockResolvedValue(recoveryResult());

    const result = await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
      dueBatchLimit: 1,
      maxDueBatches: 3,
      dueBatchBudgetMs: 0,
    });

    expect(claimDueCompensationIntentOrganizations).toHaveBeenCalledTimes(1);
    expect(result.dueBatches).toBe(1);
    expect(result.dueBatchCapReached).toBe(true);
  });

  it('escala: registro indisponível cai p/ varredura completa (correção acima de custo)', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations.mockResolvedValue(null);
    organizationFindMany.mockResolvedValue([{ id: 'org-a' }]);
    recoverExpiredCompensationIntents.mockResolvedValue(recoveryResult());

    const result = await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
    });

    expect(organizationFindMany).toHaveBeenCalledTimes(1);
    expect(result.fullSweep).toBe(true);
    expect(result.organizationsProcessed).toBe(1);
  });

  it('escala: varredura completa registra organização suja p/ retry no próximo tick, sem esperar o fallback', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-suja' }, { id: 'org-limpa' }]);
    recoverExpiredCompensationIntents.mockImplementation(async (organizationId: string) =>
      organizationId === 'org-suja'
        ? recoveryResult({ backlogRemaining: true, failed: true })
        : recoveryResult(),
    );

    await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
      maxBacklogRounds: 0,
    });

    expect(registerCompensationIntentOrganization).toHaveBeenCalledWith('org-suja', 2_000);
    expect(registerCompensationIntentOrganization).not.toHaveBeenCalledWith('org-limpa', 2_000);
  });

  it('escala: concorrência limitada por rodada (nem sequencial nem rajada sem teto)', async () => {
    const orgs = Array.from({ length: 12 }, (_, i) => ({ id: `org-${i}` }));
    organizationFindMany.mockResolvedValue(orgs);
    let inFlight = 0;
    let maxInFlight = 0;
    recoverExpiredCompensationIntents.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return recoveryResult();
    });

    const result = await runCompensationIntentRecoverySweep({ sleep: vi.fn(async () => {}) });

    expect(result.organizationsProcessed).toBe(12);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(5);
  });

  it('falha na descoberta propaga para retry/DLQ do job', async () => {
    organizationFindMany.mockRejectedValue(new Error('banco indisponível'));

    await expect(runCompensationIntentRecoverySweep()).rejects.toThrow('banco indisponível');
    expect(recoverExpiredCompensationIntents).not.toHaveBeenCalled();
  });
});


describe('métrica backlog intent', () => {
  it('publica backlog/falha/teto do tick e limpa as séries no tick limpo seguinte', async () => {
    claimCompensationIntentFullSweep.mockResolvedValue(false);
    claimDueCompensationIntentOrganizations.mockResolvedValue([
      { organizationId: 'org-backlog', dueAt: 10_000 },
      { organizationId: 'org-falha', dueAt: 10_000 },
    ]);
    recoverExpiredCompensationIntents.mockImplementation(async (organizationId: string) =>
      organizationId === 'org-backlog'
        ? recoveryResult({ backlogRemaining: true })
        : recoveryResult({ failed: true, throttled: true }),
    );

    await runCompensationIntentRecoverySweep({
      sleep: vi.fn(async () => {}),
      now: 2_000,
      dueBatchLimit: 2,
      maxDueBatches: 1,
      maxBacklogRounds: 0,
    });

    const organizations = client.register.getSingleMetric(
      'compensation_intent_recovery_organizations',
    ) as client.Gauge<'state'> | undefined;
    expect(organizations).toBeDefined();
    const values = Object.fromEntries(
      (await organizations!.get()).values.map((value) => [value.labels.state, value.value]),
    );
    expect(values).toMatchObject({ processed: 2, backlog: 1, failed: 1, throttled: 1 });

    const cap = client.register.getSingleMetric(
      'compensation_intent_recovery_due_batch_cap_reached',
    ) as client.Gauge<string> | undefined;
    expect((await cap!.get()).values[0]?.value).toBe(1);
    const batches = client.register.getSingleMetric(
      'compensation_intent_recovery_due_batches',
    ) as client.Gauge<string> | undefined;
    expect((await batches!.get()).values[0]?.value).toBe(1);
    const capTotal = client.register.getSingleMetric(
      'compensation_intent_recovery_due_batch_cap_reached_total',
    ) as client.Counter<string> | undefined;
    const capTotalAfterCap = (await capTotal!.get()).values[0]?.value ?? 0;
    expect(capTotalAfterCap).toBeGreaterThanOrEqual(1);
    const fullSweep = client.register.getSingleMetric(
      'compensation_intent_recovery_full_sweep',
    ) as client.Gauge<string> | undefined;
    expect((await fullSweep!.get()).values[0]?.value).toBe(0);
    // Carimbo do último tick deste processo: é o que permite à regra
    // descartar retrato congelado de réplica que parou de tickar.
    const lastTick = client.register.getSingleMetric(
      'compensation_intent_recovery_last_timestamp_seconds',
    ) as client.Gauge<string> | undefined;
    expect(lastTick).toBeDefined();
    const lastTickSeconds = (await lastTick!.get()).values[0]?.value ?? 0;
    expect(lastTickSeconds).toBeGreaterThan(Date.now() / 1000 - 60);
    expect(lastTickSeconds).toBeLessThanOrEqual(Date.now() / 1000 + 1);

    claimDueCompensationIntentOrganizations.mockResolvedValue([]);
    await runCompensationIntentRecoverySweep({ sleep: vi.fn(async () => {}), now: 3_000 });
    const cleared = Object.fromEntries(
      (await organizations!.get()).values.map((value) => [value.labels.state, value.value]),
    );
    expect(cleared).toMatchObject({ processed: 0, backlog: 0, failed: 0, throttled: 0 });
    expect((await cap!.get()).values[0]?.value).toBe(0);
    // Claim vazio conta como lote reivindicado no resultado (semântica atual).
    expect((await batches!.get()).values[0]?.value).toBe(1);
    // Tick limpo não incrementa o contador de teto (só o gauge zera).
    expect((await capTotal!.get()).values[0]?.value).toBe(capTotalAfterCap);
  });
});
