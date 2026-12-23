import { describe, expect, it } from 'vitest';
import { FailoverEngine } from './FailoverEngine.js';
import { providerManager } from './ProviderManager.js';

function fakeProvider(id: string, healthy = true) {
  return {
    id,
    name: id,
    type: 'LLM' as const,
    initialize: async () => {},
    process: async () => ({ text: id, latencyMs: 1 }),
    checkHealth: async () => healthy,
    destroy: async () => {},
  };
}

describe('FailoverEngine — timeout por tentativa e dedupe (FIX-SERVICOS-3-20261215)', () => {
  it('provedor pendurado vira falha no teto e o fallback responde', async () => {
    providerManager.registerProvider(fakeProvider('hang-test') as never);
    providerManager.registerProvider(fakeProvider('ok-test') as never);
    const engine = new FailoverEngine();
    const result = await engine.executeWithFailover(
      's1',
      'op',
      'hang-test',
      'LLM',
      ['ok-test'],
      async (provider) => {
        if (provider.id === 'hang-test') return new Promise<string>(() => {});
        return 'resposta';
      },
      undefined,
      50,
    );
    expect(result.result).toBe('resposta');
    expect(result.providerUsed).toBe('ok-test');
    expect(result.usedFallback).toBe(true);
    expect(result.failedProviders).toEqual(['hang-test']);
  });

  it('preferido repetido nos fallbacks é tentado uma única vez', async () => {
    providerManager.registerProvider(fakeProvider('dup-test') as never);
    const engine = new FailoverEngine();
    let calls = 0;
    await expect(
      engine.executeWithFailover(
        's2',
        'op',
        'dup-test',
        'LLM',
        ['dup-test', 'dup-test'],
        async () => {
          calls++;
          throw new Error('down');
        },
        undefined,
        50,
      ),
    ).rejects.toThrow(/All providers failed/);
    expect(calls).toBe(1);
  });
});
