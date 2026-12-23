import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetDeferredAutomationRedisCleanupsForTests,
  DEFERRED_CLEANUP_DELAYS_MS,
  MAX_DEFERRED_CLEANUPS,
  scheduleDeferredAutomationRedisCleanup,
} from '../automation-redis-retry.js';

describe('scheduleDeferredAutomationRedisCleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetDeferredAutomationRedisCleanupsForTests();
  });

  afterEach(() => {
    __resetDeferredAutomationRedisCleanupsForTests();
    vi.useRealTimers();
  });

  it('outage longa: tenta com backoff até esgotar e declara via onExhausted', async () => {
    const operation = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const onExhausted = vi.fn();
    expect(scheduleDeferredAutomationRedisCleanup({ id: 'claim:x', operation, onExhausted })).toBe(
      'scheduled',
    );

    const totalDelay = DEFERRED_CLEANUP_DELAYS_MS.reduce((sum, delay) => sum + delay, 0);
    await vi.advanceTimersByTimeAsync(totalDelay);
    expect(operation).toHaveBeenCalledTimes(DEFERRED_CLEANUP_DELAYS_MS.length);
    expect(onExhausted).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(totalDelay);
    expect(operation).toHaveBeenCalledTimes(DEFERRED_CLEANUP_DELAYS_MS.length);
  });

  it('auth durante o diferido para na hora e declara via onExhausted', async () => {
    const operation = vi.fn(async () => {
      throw new Error('WRONGPASS invalid username-password pair');
    });
    const onExhausted = vi.fn();
    scheduleDeferredAutomationRedisCleanup({ id: 'quota:x', operation, onExhausted });

    await vi.advanceTimersByTimeAsync(DEFERRED_CLEANUP_DELAYS_MS[0]);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(onExhausted).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('operação que conclui sem efeito a desfazer não repete', async () => {
    const operation = vi.fn(async () => false);
    const onSuccess = vi.fn();
    const onExhausted = vi.fn();
    scheduleDeferredAutomationRedisCleanup({
      id: 'claim:outro-processo',
      operation,
      onSuccess,
      onExhausted,
    });

    await vi.advanceTimersByTimeAsync(DEFERRED_CLEANUP_DELAYS_MS[0]);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onExhausted).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('teto de pendências descarta sem crescer sem bound; duplicado não consome vaga', () => {
    const operation = vi.fn(async () => true);
    for (let i = 0; i < MAX_DEFERRED_CLEANUPS; i += 1) {
      expect(scheduleDeferredAutomationRedisCleanup({ id: `claim:${i}`, operation })).toBe(
        'scheduled',
      );
    }
    expect(scheduleDeferredAutomationRedisCleanup({ id: 'claim:0', operation })).toBe('duplicate');
    expect(scheduleDeferredAutomationRedisCleanup({ id: 'claim:extra', operation })).toBe(
      'dropped',
    );
  });
});
