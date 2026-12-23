import { describe, expect, it, vi } from 'vitest';
import { retryWithBackoff, TransientHttpError } from './retryWithBackoff.js';

describe('retryWithBackoff — tetos (FIX-SERVICOS-3-20261215)', () => {
  it('Retry-After absurdo é limitado ao maxBackoffMs', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const pending = retryWithBackoff(
        async () => {
          calls++;
          if (calls === 1) throw new TransientHttpError('429', 429, 3_600_000);
          return 'ok';
        },
        { label: 'test', maxAttempts: 2, baseBackoffMs: 10, maxBackoffMs: 100 },
      );
      await vi.advanceTimersByTimeAsync(100);
      await expect(pending).resolves.toBe('ok');
      expect(calls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('maxAttempts é limitado a 8', async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(
        async () => {
          calls++;
          throw new TransientHttpError('503', 503, 0);
        },
        { label: 'test', maxAttempts: 999, baseBackoffMs: 1, maxBackoffMs: 1 },
      ),
    ).rejects.toBeInstanceOf(TransientHttpError);
    expect(calls).toBe(8);
  });
});
