import { beforeEach, describe, expect, it, vi } from 'vitest';

// Circuit-breaker distribuído por tenant+regra: estado no Redis (hash + Lua atômico) com
// fallback em memória por instância. O Redis falso implementa a semântica dos scripts
// (check/record-failure/record-success) sobre um Map compartilhado, para exercitar a
// lógica real do serviço — inclusive "outra instância" lendo o mesmo estado.

const mocks = vi.hoisted(() => ({
  redisConfigured: true,
  evalFails: false,
  hashes: new Map<
    string,
    { failures: number; openUntil: number; probeUntil: number; expiresAt: number }
  >(),
}));

vi.mock('../../../lib/queue/redis.js', () => ({
  get redisConfigured() {
    return mocks.redisConfigured;
  },
  cacheConnection: {
    eval: vi.fn(
      async (
        script: string,
        _numKeys: number,
        key: string,
        nowRaw: string,
        thresholdRaw: string,
        cooldownRaw: string,
        _ttlRaw: string,
        probeLeaseRaw: string,
        probeTokenRaw: string,
      ) => {
        if (mocks.evalFails) throw new Error('ECONNREFUSED');
        const now = Number(nowRaw);
        const current = mocks.hashes.get(key);
        const live = current && current.expiresAt > now ? current : undefined;
        if (script.includes('circuit-check')) {
          if (!live) return [0, 0, 0, 0];
          if (live.openUntil > now) return [live.failures, live.openUntil, live.probeUntil, 0];
          if (live.failures >= Number(thresholdRaw) && live.openUntil > 0) {
            if (live.probeUntil > now) return [live.failures, live.probeUntil, live.probeUntil, 0];
            live.probeUntil = now + Number(probeLeaseRaw);
            live.expiresAt = now + Number(cooldownRaw) * 4;
            return [live.failures, live.openUntil, live.probeUntil, 1];
          }
          return [live.failures, live.openUntil, live.probeUntil, 0];
        }
        if (script.includes('circuit-release-probe')) {
          if (live && live.probeUntil === Number(probeTokenRaw)) live.probeUntil = 0;
          return live ? [live.failures, live.openUntil, live.probeUntil, 0] : [0, 0, 0, 0];
        }
        if (script.includes('circuit-record-failure')) {
          const failures = (live?.failures ?? 0) + 1;
          const openUntil =
            failures >= Number(thresholdRaw) ? now + Number(cooldownRaw) : (live?.openUntil ?? 0);
          mocks.hashes.set(key, {
            failures,
            openUntil,
            probeUntil: 0,
            expiresAt: now + Number(cooldownRaw) * 4,
          });
          return [failures, openUntil, 0, 0];
        }
        if (script.includes('circuit-record-success')) {
          mocks.hashes.delete(key);
          return [0, 0, 0, 0];
        }
        throw new Error(`script desconhecido: ${script.slice(0, 40)}`);
      },
    ),
  },
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  __resetAutomationCircuitBreakerForTests,
  checkAutomationCircuit,
  recordAutomationCircuitFailure,
  recordAutomationCircuitSuccess,
  releaseAutomationCircuitProbe,
} from '../automation-circuit-breaker.service.js';

const NOW = 1_700_000_000_000;
const input = { organizationId: 'org-1', automationId: 'auto-1' };

describe('circuit-breaker distribuído — Redis', () => {
  beforeEach(() => {
    mocks.redisConfigured = true;
    mocks.evalFails = false;
    mocks.hashes.clear();
    __resetAutomationCircuitBreakerForTests();
  });

  it('abre após 5 falhas consecutivas e pula durante o cooldown de 5min', async () => {
    for (let i = 0; i < 4; i++) {
      const r = await recordAutomationCircuitFailure(input, NOW);
      expect(r).toMatchObject({ open: false, failures: i + 1, source: 'redis' });
    }
    const fifth = await recordAutomationCircuitFailure(input, NOW);
    expect(fifth).toMatchObject({ open: true, failures: 5, source: 'redis' });

    await expect(checkAutomationCircuit(input, NOW + 1_000)).resolves.toMatchObject({
      open: true,
      failures: 5,
      source: 'redis',
    });
  });

  it('cooldown expirado volta a permitir; nova falha reabre na hora', async () => {
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    const afterCooldown = NOW + 5 * 60_000 + 1;
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      open: false,
    });
    const again = await recordAutomationCircuitFailure(input, afterCooldown);
    expect(again).toMatchObject({ open: true, failures: 6 });
  });

  it('half-open: só um probe passa após o cooldown; concorrente é negado', async () => {
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    const afterCooldown = NOW + 5 * 60_000 + 1;
    const probe = await checkAutomationCircuit(input, afterCooldown);
    expect(probe).toMatchObject({ open: false, probe: true, source: 'redis' });
    // Thundering herd: segundo check concorrente não passa enquanto o probe voa.
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      open: true,
      probe: false,
    });
    // Tenant vizinho não é afetado pelo probe.
    await expect(
      checkAutomationCircuit({ organizationId: 'org-2', automationId: 'auto-1' }, afterCooldown),
    ).resolves.toMatchObject({ open: false, probe: false, failures: 0 });
    // Sucesso do probe fecha e zera.
    await recordAutomationCircuitSuccess(input, afterCooldown);
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      open: false,
      probe: false,
      failures: 0,
    });
  });

  it('half-open: falha do probe reabre; lease expirado libera novo probe', async () => {
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    const afterCooldown = NOW + 5 * 60_000 + 1;
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      probe: true,
    });
    const reopened = await recordAutomationCircuitFailure(input, afterCooldown);
    expect(reopened).toMatchObject({ open: true, failures: 6 });
    await expect(checkAutomationCircuit(input, afterCooldown + 1_000)).resolves.toMatchObject({
      open: true,
      probe: false,
    });

    // Novo ciclo: probe adquirido e nunca concluído (crash) expira pelo lease.
    const secondCooldown = afterCooldown + 5 * 60_000 + 1;
    const probe = await checkAutomationCircuit(input, secondCooldown);
    expect(probe).toMatchObject({ open: false, probe: true });
    await expect(checkAutomationCircuit(input, probe.probeUntil + 1)).resolves.toMatchObject({
      open: false,
      probe: true,
    });
  });

  it('half-open: release do probe (rate-limit/duplicate) libera o próximo na hora', async () => {
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    const afterCooldown = NOW + 5 * 60_000 + 1;
    const probe = await checkAutomationCircuit(input, afterCooldown);
    expect(probe.probe).toBe(true);
    await releaseAutomationCircuitProbe(input, probe.probeUntil, afterCooldown);
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      open: false,
      probe: true,
    });
  });

  it('sucesso zera falhas e fecha o circuito', async () => {
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    await recordAutomationCircuitSuccess(input);
    await expect(checkAutomationCircuit(input, NOW)).resolves.toMatchObject({
      open: false,
      failures: 0,
    });
    const r = await recordAutomationCircuitFailure(input, NOW);
    expect(r).toMatchObject({ open: false, failures: 1 });
  });

  it('tenant e regra isolados: abertura de um não pula o outro', async () => {
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    await expect(checkAutomationCircuit(input, NOW)).resolves.toMatchObject({ open: true });
    await expect(
      checkAutomationCircuit({ organizationId: 'org-2', automationId: 'auto-1' }, NOW),
    ).resolves.toMatchObject({ open: false, failures: 0 });
    await expect(
      checkAutomationCircuit({ organizationId: 'org-1', automationId: 'auto-2' }, NOW),
    ).resolves.toMatchObject({ open: false, failures: 0 });
  });
});

describe('circuit-breaker — fallback por instância sem Redis', () => {
  beforeEach(() => {
    mocks.hashes.clear();
    __resetAutomationCircuitBreakerForTests();
  });

  it('sem Redis configurado, abre localmente após 5 falhas (source memory)', async () => {
    mocks.redisConfigured = false;
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    await expect(checkAutomationCircuit(input, NOW + 1_000)).resolves.toMatchObject({
      open: true,
      failures: 5,
      source: 'memory',
    });
    await recordAutomationCircuitSuccess(input);
    await expect(checkAutomationCircuit(input, NOW)).resolves.toMatchObject({
      open: false,
      failures: 0,
      source: 'memory',
    });
  });

  it('sem Redis, half-open também admite um único probe por instância', async () => {
    mocks.redisConfigured = false;
    for (let i = 0; i < 5; i++) await recordAutomationCircuitFailure(input, NOW);
    const afterCooldown = NOW + 5 * 60_000 + 1;
    const probe = await checkAutomationCircuit(input, afterCooldown);
    expect(probe).toMatchObject({ open: false, probe: true, source: 'memory' });
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      open: true,
      probe: false,
      source: 'memory',
    });
    await releaseAutomationCircuitProbe(input, probe.probeUntil, afterCooldown);
    await expect(checkAutomationCircuit(input, afterCooldown)).resolves.toMatchObject({
      open: false,
      probe: true,
      source: 'memory',
    });
    const reopened = await recordAutomationCircuitFailure(input, afterCooldown);
    expect(reopened).toMatchObject({ open: true, failures: 6, source: 'memory' });
  });

  it('Redis indisponível cai para memória sem lançar', async () => {
    mocks.redisConfigured = true;
    mocks.evalFails = true;
    for (let i = 0; i < 5; i++) {
      await expect(recordAutomationCircuitFailure(input, NOW)).resolves.toMatchObject({
        source: 'memory',
      });
    }
    await expect(checkAutomationCircuit(input, NOW)).resolves.toMatchObject({
      open: true,
      source: 'memory',
    });
  });
});
