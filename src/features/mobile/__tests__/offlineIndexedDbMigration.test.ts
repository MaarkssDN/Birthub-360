import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultOfflineStorage,
  EncryptedStorageAdapter,
} from '../services/encryptedOfflineStorage.service.js';
import {
  IndexedDbStorageAdapter,
  isIndexedDbAvailable,
} from '../services/indexedDbStorage.service.js';
import type { StorageAdapter } from '../services/offlineStorageAdapter.js';

/** Adaptador em memória com enumeração, para testar a migração sem IndexedDB. */
class MapAdapter implements StorageAdapter {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  listKeys(prefix: string): string[] {
    return [...this.map.keys()].filter((k) => k.startsWith(prefix));
  }
}

async function testKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/**
 * Fake mínimo de IndexedDB (sem dependência nova): bancos/stores em Map,
 * callbacks assíncronos via microtask e modos de falha injetáveis para
 * cobrir open/request/transação do IndexedDbStorageAdapter.
 */
interface FakeIdbOptions {
  failOpen?: 'error' | 'blocked';
  failRequest?: boolean;
  failTx?: 'error' | 'abort';
  preexistingStore?: boolean;
}

function installFakeIndexedDb(options: FakeIdbOptions = {}): Map<string, Map<string, unknown>> {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();
  const factory = {
    open(name: string) {
      const request: Record<string, unknown> = { result: undefined, error: null };
      queueMicrotask(() => {
        if (options.failOpen === 'error') {
          request.error = new Error('open falhou');
          (request.onerror as (() => void) | undefined)?.();
          return;
        }
        if (options.failOpen === 'blocked') {
          (request.onblocked as (() => void) | undefined)?.();
          return;
        }
        let stores = databases.get(name);
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }
        if (options.preexistingStore && !stores.has('kv')) stores.set('kv', new Map());
        const db = {
          objectStoreNames: { contains: (store: string) => stores.has(store) },
          createObjectStore(store: string) {
            if (!stores.has(store)) stores.set(store, new Map());
            return {};
          },
          close() {},
          transaction(store: string) {
            const data = stores.get(store) ?? new Map<string, unknown>();
            stores.set(store, data);
            const tx: Record<string, unknown> = { error: null };
            const makeRequest = (run: () => unknown) => {
              const req: Record<string, unknown> = { result: undefined, error: null };
              queueMicrotask(() => {
                if (options.failRequest) {
                  req.error = new Error('request falhou');
                  (req.onerror as (() => void) | undefined)?.();
                  return;
                }
                req.result = run();
                (req.onsuccess as (() => void) | undefined)?.();
                queueMicrotask(() => {
                  if (options.failTx === 'error') {
                    tx.error = new Error('tx falhou');
                    (tx.onerror as (() => void) | undefined)?.();
                  } else if (options.failTx === 'abort') {
                    tx.error = new Error('tx abortada');
                    (tx.onabort as (() => void) | undefined)?.();
                  } else {
                    (tx.oncomplete as (() => void) | undefined)?.();
                  }
                });
              });
              return req;
            };
            tx.objectStore = () => ({
              get: (key: string) => makeRequest(() => data.get(key)),
              put: (value: unknown, key: string) =>
                makeRequest(() => {
                  data.set(key, value);
                  return key;
                }),
              delete: (key: string) =>
                makeRequest(() => {
                  data.delete(key);
                  return undefined;
                }),
              getAllKeys: () => makeRequest(() => [...data.keys()]),
            });
            return tx;
          },
        };
        request.result = db;
        (request.onupgradeneeded as (() => void) | undefined)?.();
        (request.onsuccess as (() => void) | undefined)?.();
      });
      return request;
    },
  };
  vi.stubGlobal('indexedDB', factory);
  return databases as unknown as Map<string, Map<string, unknown>>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Bóris 85 — migração localStorage -> IndexedDB sem perda (sucessor do #1218). */
describe('[85 · Bóris] migração legada da fila offline', () => {
  it('lê do legado, copia para a base e remove do legado', async () => {
    const key = await testKey();
    const legacy = new MapAdapter();
    const base = new MapAdapter();
    const writer = new EncryptedStorageAdapter({ baseStorage: legacy, cryptoKey: key });
    await writer.setItem('fila:orgA:u1', 'conteudo-legado');

    const migrated = new EncryptedStorageAdapter({
      baseStorage: base,
      legacyStorage: legacy,
      cryptoKey: key,
    });
    expect(await migrated.getItem('fila:orgA:u1')).toBe('conteudo-legado');
    expect(legacy.map.has('fila:orgA:u1')).toBe(false);
    expect(base.map.get('fila:orgA:u1')).toMatch(/^bh360enc:v1:/);
    expect(await migrated.getItem('fila:orgA:u1')).toBe('conteudo-legado');
  });

  it('escrita nova remove sombra legada e removeItem apaga dos dois', async () => {
    const key = await testKey();
    const legacy = new MapAdapter();
    const base = new MapAdapter();
    legacy.map.set('fila:x', 'velho');
    const storage = new EncryptedStorageAdapter({
      baseStorage: base,
      legacyStorage: legacy,
      cryptoKey: key,
    });
    await storage.setItem('fila:x', 'novo');
    expect(legacy.map.has('fila:x')).toBe(false);
    expect(await storage.getItem('fila:x')).toBe('novo');
    legacy.map.set('fila:x', 'sombra');
    await storage.removeItem('fila:x');
    expect(base.map.has('fila:x')).toBe(false);
    expect(legacy.map.has('fila:x')).toBe(false);
  });

  it('listKeys une base e legado sem duplicar (expurgo multi-escopo)', async () => {
    const key = await testKey();
    const legacy = new MapAdapter();
    const base = new MapAdapter();
    base.map.set('fila:orgA:u1', 'a');
    legacy.map.set('fila:orgA:u1', 'a-legado');
    legacy.map.set('fila:orgB:u2', 'b');
    legacy.map.set('outra:chave', 'c');
    const storage = new EncryptedStorageAdapter({
      baseStorage: base,
      legacyStorage: legacy,
      cryptoKey: key,
    });
    expect((await storage.listKeys('fila:')).sort()).toEqual(['fila:orgA:u1', 'fila:orgB:u2']);
  });

  it('falha na cópia da migração propaga e preserva o legado (sem perda)', async () => {
    const key = await testKey();
    const legacy = new MapAdapter();
    legacy.map.set('fila:x', 'conteudo-legado');
    const baseQuebrada: StorageAdapter = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
      listKeys: () => [],
    };
    const storage = new EncryptedStorageAdapter({
      baseStorage: baseQuebrada,
      legacyStorage: legacy,
      cryptoKey: key,
    });
    await expect(storage.getItem('fila:x')).rejects.toThrow('quota');
    expect(legacy.map.get('fila:x')).toBe('conteudo-legado');
  });

  it('legado em texto claro migra e é lido; chave ausente nos dois retorna null', async () => {
    const key = await testKey();
    const legacy = new MapAdapter();
    const base = new MapAdapter();
    legacy.map.set('fila:claro', 'texto-claro');
    const storage = new EncryptedStorageAdapter({
      baseStorage: base,
      legacyStorage: legacy,
      cryptoKey: key,
    });
    expect(await storage.getItem('fila:claro')).toBe('texto-claro');
    expect(base.map.get('fila:claro')).toBe('texto-claro');
    expect(await storage.getItem('fila:ausente')).toBeNull();
  });
});

describe('[85 · Bóris] IndexedDbStorageAdapter (fake IDB)', () => {
  it('grava/lê/remove/enumera com prefixo, isolando escopos', async () => {
    installFakeIndexedDb();
    expect(isIndexedDbAvailable()).toBe(true);
    const idb = new IndexedDbStorageAdapter();
    expect(await idb.getItem('fila:orgA:u1')).toBeNull();
    await idb.setItem('fila:orgA:u1', 'a');
    await idb.setItem('fila:orgB:u2', 'b');
    await idb.setItem('outra:chave', 'c');
    expect(await idb.getItem('fila:orgA:u1')).toBe('a');
    expect((await idb.listKeys('fila:')).sort()).toEqual(['fila:orgA:u1', 'fila:orgB:u2']);
    await idb.removeItem('fila:orgA:u1');
    expect(await idb.getItem('fila:orgA:u1')).toBeNull();
    expect(await idb.listKeys('fila:')).toEqual(['fila:orgB:u2']);
  });

  it('valor não-string gravado por outra via lê como null', async () => {
    const databases = installFakeIndexedDb();
    const idb = new IndexedDbStorageAdapter();
    await idb.setItem('fila:x', 'ok');
    const stores = databases.get('birthhub360-offline') as unknown as Map<
      string,
      Map<string, unknown>
    >;
    stores.get('kv')!.set('fila:numero', 42);
    stores.get('kv')!.set(7 as unknown as string, 'chave-numerica');
    expect(await idb.getItem('fila:numero')).toBeNull();
    // Enumeração filtra por chave string+prefixo (valor inválido não some da lista).
    expect((await idb.listKeys('fila:')).sort()).toEqual(['fila:numero', 'fila:x']);
  });

  it('store pré-existente não é recriado no upgrade', async () => {
    installFakeIndexedDb({ preexistingStore: true });
    const idb = new IndexedDbStorageAdapter();
    await idb.setItem('fila:x', 'v');
    expect(await idb.getItem('fila:x')).toBe('v');
  });

  it('erro de abertura propaga e a próxima tentativa reabre', async () => {
    installFakeIndexedDb({ failOpen: 'error' });
    const idb = new IndexedDbStorageAdapter();
    await expect(idb.getItem('fila:x')).rejects.toThrow('open falhou');
    installFakeIndexedDb();
    await idb.setItem('fila:x', 'v');
    expect(await idb.getItem('fila:x')).toBe('v');
  });

  it('abertura bloqueada por outra conexão rejeita com erro exato', async () => {
    installFakeIndexedDb({ failOpen: 'blocked' });
    const idb = new IndexedDbStorageAdapter();
    await expect(idb.setItem('fila:x', 'v')).rejects.toThrow(
      'IndexedDB bloqueado por outra conexão',
    );
  });

  it('erro de request propaga (sem sucesso silencioso)', async () => {
    installFakeIndexedDb({ failRequest: true });
    const idb = new IndexedDbStorageAdapter();
    await expect(idb.setItem('fila:x', 'v')).rejects.toThrow('request falhou');
  });

  it('erro e abort de transação propagam (só resolve no commit)', async () => {
    installFakeIndexedDb({ failTx: 'error' });
    await expect(new IndexedDbStorageAdapter().setItem('fila:x', 'v')).rejects.toThrow(
      'tx falhou',
    );
    installFakeIndexedDb({ failTx: 'abort' });
    await expect(new IndexedDbStorageAdapter().removeItem('fila:x')).rejects.toThrow(
      'tx abortada',
    );
  });

  it('sem IndexedDB no ambiente, disponibilidade é false', () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(isIndexedDbAvailable()).toBe(false);
  });
});

describe('[85 · Bóris] createDefaultOfflineStorage', () => {
  it('com IndexedDB disponível, fila cifrada mora em IDB e migra o legado', async () => {
    const databases = installFakeIndexedDb();
    const storage = createDefaultOfflineStorage();
    expect(storage).toBeInstanceOf(EncryptedStorageAdapter);
    await storage.setItem('fila:orgA:u1', 'conteudo');
    expect(await storage.getItem('fila:orgA:u1')).toBe('conteudo');
    const stores = databases.get('birthhub360-offline') as unknown as Map<
      string,
      Map<string, unknown>
    >;
    expect(String(stores.get('kv')!.get('fila:orgA:u1'))).toMatch(/^bh360enc:v1:/);
    await storage.removeItem('fila:orgA:u1');
    expect(await storage.getItem('fila:orgA:u1')).toBeNull();
  });

  it('sem IndexedDB, mantém o comportamento anterior (cifrado em localStorage)', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const storage = createDefaultOfflineStorage();
    expect(storage).toBeInstanceOf(EncryptedStorageAdapter);
    await storage.setItem('fila:sem-idb', 'conteudo');
    expect(await storage.getItem('fila:sem-idb')).toBe('conteudo');
    await storage.removeItem('fila:sem-idb');
  });
});
