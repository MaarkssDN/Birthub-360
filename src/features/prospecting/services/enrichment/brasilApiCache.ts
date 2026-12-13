/**
 * Cache BrasilAPI por CNPJ+competência (prospecção R$ 0, fatia F3 —
 * Agente 43 Amon, desenho do Ravi 40).
 *
 * A BrasilAPI é gratuita mas rate-limitada; o cadastro muda na cadência
 * mensal da competência, então repetir a chamada do mesmo CNPJ dentro da
 * mesma competência é desperdício e risco de 429. Regras:
 * - chave = CNPJ (14 dígitos) + competência (YYYY-MM);
 * - resultado encontrado vale até o fim da competência;
 * - "não encontrado" (404 definitivo) vale 24h — empresa pode abrir;
 * - erro transitório (timeout/5xx/429/inválido) nunca é cacheado;
 * - chamadas concorrentes da mesma chave compartilham uma única busca.
 *
 * Store injetado: o padrão é em memória por processo (limite declarado —
 * múltiplas instâncias não compartilham); adaptador Redis/DB é fatia
 * seguinte com os donos de infra/dados.
 */

export interface BrasilApiCacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface BrasilApiCacheStore<T> {
  get(key: string): BrasilApiCacheEntry<T> | undefined;
  set(key: string, entry: BrasilApiCacheEntry<T>): void;
  delete(key: string): void;
  size(): number;
}

export class InMemoryBrasilApiCacheStore<T> implements BrasilApiCacheStore<T> {
  private readonly entries = new Map<string, BrasilApiCacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 5000) {
    this.maxEntries = maxEntries;
  }

  get(key: string): BrasilApiCacheEntry<T> | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    // Recência para evicção simples (Map preserva ordem de inserção).
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(key: string, entry: BrasilApiCacheEntry<T>): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  size(): number {
    return this.entries.size;
  }
}

export interface CacheableLookup {
  found: boolean;
  error?: string;
}

const NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000;

export function competenciaOf(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}`;
}

/** Fim da competência (primeiro instante do mês seguinte, UTC). */
export function competenciaEndMs(competencia: string): number {
  const [year, month] = competencia.split('-').map(Number);
  return Date.UTC(year, month, 1);
}

export class BrasilApiCnpjCache<T extends CacheableLookup> {
  private readonly inFlight = new Map<string, Promise<T>>();
  private hits = 0;
  private misses = 0;

  private readonly store: BrasilApiCacheStore<T>;
  private readonly now: () => number;

  constructor(
    store: BrasilApiCacheStore<T> = new InMemoryBrasilApiCacheStore<T>(),
    now: () => number = Date.now,
  ) {
    this.store = store;
    this.now = now;
  }

  stats(): { hits: number; misses: number; size: number } {
    return { hits: this.hits, misses: this.misses, size: this.store.size() };
  }

  async getOrFetch(
    cnpjDigits: string,
    competencia: string,
    fetcher: () => Promise<T>,
  ): Promise<T> {
    const key = `${cnpjDigits}:${competencia}`;
    const cached = this.store.get(key);
    if (cached && cached.expiresAt > this.now()) {
      this.hits++;
      return cached.value;
    }
    if (cached) this.store.delete(key);

    const pending = this.inFlight.get(key);
    if (pending) {
      this.hits++;
      return pending;
    }

    this.misses++;
    const promise = (async () => {
      const result = await fetcher();
      if (result.found) {
        this.store.set(key, { value: result, expiresAt: competenciaEndMs(competencia) });
      } else if (result.error === 'not_found') {
        this.store.set(key, { value: result, expiresAt: this.now() + NOT_FOUND_TTL_MS });
      }
      return result;
    })();
    this.inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(key);
    }
  }
}
