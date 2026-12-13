import { describe, expect, it, vi } from 'vitest';
import {
  BrasilApiCnpjCache,
  InMemoryBrasilApiCacheStore,
  competenciaEndMs,
  competenciaOf,
  type CacheableLookup,
} from '../brasilApiCache.js';

const found: CacheableLookup = { found: true };
const CNPJ = '11222333000181';

describe('cache BrasilAPI F3', () => {
  it('competência e fim da competência', () => {
    expect(competenciaOf(new Date('2026-12-13T05:00:00Z'))).toBe('2026-12');
    expect(competenciaEndMs('2026-12')).toBe(Date.UTC(2027, 0, 1));
  });

  it('segunda chamada na mesma competência não busca de novo', async () => {
    const cache = new BrasilApiCnpjCache(new InMemoryBrasilApiCacheStore(), () =>
      Date.UTC(2026, 11, 13),
    );
    const fetcher = vi.fn(async () => found);
    await cache.getOrFetch(CNPJ, '2026-12', fetcher);
    await cache.getOrFetch(CNPJ, '2026-12', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.stats()).toMatchObject({ hits: 1, misses: 1 });
  });

  it('competência nova busca de novo; expirado também', async () => {
    let now = Date.UTC(2026, 11, 13);
    const cache = new BrasilApiCnpjCache(new InMemoryBrasilApiCacheStore(), () => now);
    const fetcher = vi.fn(async () => found);
    await cache.getOrFetch(CNPJ, '2026-12', fetcher);
    await cache.getOrFetch(CNPJ, '2027-01', fetcher);
    now = Date.UTC(2027, 0, 2);
    await cache.getOrFetch(CNPJ, '2026-12', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('404 cacheia 24h; erro transitório nunca cacheia', async () => {
    const cache = new BrasilApiCnpjCache(new InMemoryBrasilApiCacheStore(), () =>
      Date.UTC(2026, 11, 13),
    );
    const notFound = vi.fn(async (): Promise<CacheableLookup> => ({ found: false, error: 'not_found' }));
    await cache.getOrFetch(CNPJ, '2026-12', notFound);
    await cache.getOrFetch(CNPJ, '2026-12', notFound);
    expect(notFound).toHaveBeenCalledTimes(1);

    const transient = vi.fn(
      async (): Promise<CacheableLookup> => ({ found: false, error: 'upstream_error_429' }),
    );
    await cache.getOrFetch('44555666000177', '2026-12', transient);
    await cache.getOrFetch('44555666000177', '2026-12', transient);
    expect(transient).toHaveBeenCalledTimes(2);
  });

  it('concorrentes da mesma chave compartilham uma busca', async () => {
    const cache = new BrasilApiCnpjCache(new InMemoryBrasilApiCacheStore(), () =>
      Date.UTC(2026, 11, 13),
    );
    let resolveFetch!: (v: CacheableLookup) => void;
    const fetcher = vi.fn(() => new Promise<CacheableLookup>((r) => (resolveFetch = r)));
    const a = cache.getOrFetch(CNPJ, '2026-12', fetcher);
    const b = cache.getOrFetch(CNPJ, '2026-12', fetcher);
    resolveFetch(found);
    await Promise.all([a, b]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('store em memória evicta o mais antigo no teto', () => {
    const store = new InMemoryBrasilApiCacheStore<CacheableLookup>(2);
    store.set('a', { value: found, expiresAt: 1 });
    store.set('b', { value: found, expiresAt: 1 });
    store.set('c', { value: found, expiresAt: 1 });
    expect(store.size()).toBe(2);
    expect(store.get('a')).toBeUndefined();
  });
});
