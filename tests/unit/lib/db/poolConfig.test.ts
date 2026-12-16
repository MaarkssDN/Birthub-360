import { describe, expect, it } from 'vitest';
import {
  resolveDbPoolConfig,
  workerConcurrencyWithinPoolBudget,
} from '../../../../src/lib/db/poolConfig.js';

describe('resolveDbPoolConfig', () => {
  it('defaults de produção: max 10 e fail-fast de 10s', () => {
    expect(resolveDbPoolConfig({})).toEqual({
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  });

  it('clampa max de produção abaixo do pooler (15) e ignora env inválida', () => {
    expect(resolveDbPoolConfig({ DB_POOL_MAX: '99' }).max).toBe(14);
    expect(resolveDbPoolConfig({ DB_POOL_MAX: 'abc' }).max).toBe(10);
    expect(resolveDbPoolConfig({ DB_POOL_MAX: '0' }).max).toBe(1);
  });

  it('clampa timeouts de conexão/idle', () => {
    const cfg = resolveDbPoolConfig({
      DB_POOL_CONNECTION_TIMEOUT_MS: '999999',
      DB_POOL_IDLE_TIMEOUT_MS: '1',
    });
    expect(cfg.connectionTimeoutMillis).toBe(30_000);
    expect(cfg.idleTimeoutMillis).toBe(5_000);
  });
});

describe('workerConcurrencyWithinPoolBudget', () => {
  it('respeita o solicitado quando cabe no orçamento', () => {
    expect(workerConcurrencyWithinPoolBudget(5, 10)).toBe(5);
  });

  it('corta para pool - reserva HTTP e nunca abaixo de 1', () => {
    expect(workerConcurrencyWithinPoolBudget(5, 4)).toBe(2);
    expect(workerConcurrencyWithinPoolBudget(5, 2)).toBe(1);
    expect(workerConcurrencyWithinPoolBudget(5, 1)).toBe(1);
  });
});
