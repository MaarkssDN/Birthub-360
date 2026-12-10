import { describe, expect, it, vi } from 'vitest';
import { raceWithTimeout } from '../../../../src/shared/application/raceWithTimeout.js';

describe('raceWithTimeout', () => {
  it('devolve o valor quando o trabalho termina dentro do prazo', async () => {
    await expect(raceWithTimeout(Promise.resolve(7), 50)).resolves.toEqual({
      timedOut: false,
      value: 7,
    });
  });

  it('devolve timedOut e reporta falha tardia sem unhandledRejection', async () => {
    const late = vi.fn();
    const slow = new Promise<number>((_, reject) => setTimeout(() => reject(new Error('x')), 30));
    await expect(raceWithTimeout(slow, 5, late)).resolves.toEqual({ timedOut: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(late).toHaveBeenCalledOnce();
  });

  it('propaga rejeição ocorrida dentro do prazo', async () => {
    await expect(raceWithTimeout(Promise.reject(new Error('boom')), 50)).rejects.toThrow('boom');
  });
});
