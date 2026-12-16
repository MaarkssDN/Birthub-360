import { describe, it, expect, vi } from 'vitest';
import {
  MAX_RETRY_AFTER_MS,
  retryWithBackoff,
  TransientHttpError,
} from '@/shared/http/retryWithBackoff';

describe('retryWithBackoff — teto de Retry-After (58 ELISA, 2ª frente)', () => {
  it('Retry-After acima do teto aborta sem dormir horas nem retentar cedo', async () => {
    const attempt = vi.fn(async () => {
      throw new TransientHttpError('rate limited', 429, MAX_RETRY_AFTER_MS + 3_600_000);
    });
    await expect(
      retryWithBackoff(attempt, { label: 'test', maxAttempts: 4 }),
    ).rejects.toThrow(/rate limited/);
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});
