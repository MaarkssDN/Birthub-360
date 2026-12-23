/**
 * FIX-PROSPECCAO-57: artefato de cópia (fullwidth/zero-width) não pode furar a resiliência —
 * provider em variante ganhava circuito novo (chamada paga com circuito aberto), chave de
 * cache em variante duplicava a chamada, status transitório em variante não retentava e
 * budget textual em variante era ignorado (default frouxo no lugar do teto pedido).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearResilienceCache,
  createBudgetTracker,
  getCircuitState,
  hasFreshCacheEntry,
  isBudgetExhausted,
  isRetryableProviderStatus,
  parseSearchBudget,
  recordApiCall,
  resetAllCircuits,
  resetCircuit,
  withCache,
  withProviderCircuitBreaker,
} from '../resilience.js';

beforeEach(() => {
  clearResilienceCache();
  resetAllCircuits();
});

describe('resilience com artefato de cópia', () => {
  it('provider em variante compartilha o circuito aberto do provider limpo', async () => {
    const fail = vi.fn(async () => ({
      status: 'error' as const,
      source: 'apollo',
      latencyMs: 1,
    }));
    for (let i = 0; i < 3; i++) {
      await withProviderCircuitBreaker('apollo', fail, { failureThreshold: 3 });
    }
    expect(getCircuitState('ａｐｏｌｌｏ\ufeff')).toBe('open');

    // Mesma rajada, outra grafia: sem normalizar, ganhava circuito novo e chamava de novo.
    const blocked = await withProviderCircuitBreaker('ａｐｏｌｌｏ\ufeff', fail, {
      failureThreshold: 3,
    });
    expect(fail).toHaveBeenCalledTimes(3);
    expect(blocked.status).toBe('error');
    expect(blocked.source).toBe('apollo');

    // Reset em variante também casa o circuito limpo.
    resetCircuit('ａｐｏｌｌｏ');
    expect(getCircuitState('apollo')).toBe('closed');
  });

  it('chave de cache em variante casa a entrada limpa (sem rechamar o provider)', async () => {
    const fn = vi.fn(async () => ({ ok: true }));
    await withCache('cnpj:123', 60_000, fn);
    const hit = await withCache('ｃｎｐｊ：１２３\u200b', 60_000, fn);
    expect(hit).toEqual({ ok: true });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(hasFreshCacheEntry('ｃｎｐｊ：１２３')).toBe(true);
  });

  it('status transitório em variante continua retentável; definitivo não vira transitório', () => {
    expect(isRetryableProviderStatus('ｒａｔｅ＿ｌｉｍｉｔｅｄ\ufeff' as never)).toBe(true);
    expect(isRetryableProviderStatus('timeout' as never)).toBe(true);
    expect(isRetryableProviderStatus('ｎｏｔ＿ｆｏｕｎｄ' as never)).toBe(false);
    expect(isRetryableProviderStatus('\u200b\ufeff' as never)).toBe(false);
  });

  it('budget textual/chave em variante casa o teto pedido, sem cair no default frouxo', () => {
    expect(parseSearchBudget({ ｍａｘＰａｉｄＣｒｅｄｉｔｓ: '５', maxApiCalls: '２,０' })).toEqual(
      { maxPaidCredits: 5, maxApiCalls: 2 },
    );
    expect(parseSearchBudget({ maxEnrichments: '\u200b' })).toBeUndefined();

    const tracker = createBudgetTracker({ maxApiCalls: '１' } as never);
    expect(tracker.budget.maxApiCalls).toBe(1);
    recordApiCall(tracker, { paidCredits: '３' } as never);
    expect(tracker.used.paidCredits).toBe(3);
    expect(isBudgetExhausted(tracker)).toBe(true);
  });
});
