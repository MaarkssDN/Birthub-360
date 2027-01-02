import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ExecutionTimeoutException,
  withExecutionTimeout,
} from '../../../../src/lib/agents/executionLimits.js';

describe('ExecutionLimits — Proteção contra Travamento e Timeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('conclui com sucesso quando a ação termina antes do timeout', async () => {
    vi.useFakeTimers();
    const action = new Promise<string>((resolve) => {
      setTimeout(() => resolve('sucesso'), 10);
    });

    const promise = withExecutionTimeout(action, {
      agentRole: 'sdr',
      timeoutMs: 100,
      correlationId: 'test-timeout-ok',
    });
    await vi.advanceTimersByTimeAsync(10);

    await expect(promise).resolves.toBe('sucesso');
  });

  it('lança ExecutionTimeoutException quando a ação ultrapassa o timeout', async () => {
    vi.useFakeTimers();
    const slowAction = new Promise<string>((resolve) => {
      setTimeout(() => resolve('demorou'), 200);
    });

    const promise = withExecutionTimeout(slowAction, {
      agentRole: 'bdr',
      timeoutMs: 30,
      correlationId: 'test-timeout-fail',
    });
    const assertion = expect(promise).rejects.toThrow(ExecutionTimeoutException);
    await vi.advanceTimersByTimeAsync(30);
    await assertion;
  });
});
