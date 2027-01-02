import { afterEach, describe, expect, it, vi } from 'vitest';
import { raceWithTimeout } from '../../../../src/shared/application/raceWithTimeout.js';

describe('raceWithTimeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('devolve o valor quando o trabalho termina dentro do prazo', async () => {
    await expect(raceWithTimeout(Promise.resolve(7), 50)).resolves.toEqual({
      timedOut: false,
      value: 7,
    });
  });

  it('devolve timedOut e reporta falha tardia sem unhandledRejection', async () => {
    vi.useFakeTimers();
    const late = vi.fn();
    const slow = new Promise<number>((_, reject) => setTimeout(() => reject(new Error('x')), 30));
    const racePromise = raceWithTimeout(slow, 5, late);
    await vi.advanceTimersByTimeAsync(5);
    await expect(racePromise).resolves.toEqual({ timedOut: true });
    await vi.advanceTimersByTimeAsync(30);
    expect(late).toHaveBeenCalledOnce();
  });

  it('propaga rejeição ocorrida dentro do prazo', async () => {
    await expect(raceWithTimeout(Promise.reject(new Error('boom')), 50)).rejects.toThrow('boom');
  });
});
