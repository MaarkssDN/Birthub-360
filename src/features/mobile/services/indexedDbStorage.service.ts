/**
 * indexedDbStorage.service.ts — adaptador KV em IndexedDB para a fila offline.
 *
 * Substitui o localStorage (~5 MB, síncrono, quota estourada por áudio em
 * base64) como base do EncryptedStorageAdapter: a fila cifrada (AES-GCM) e o
 * mapa de IDs passam a morar em IndexedDB, com quota muito maior e escrita
 * assíncrona transacional. As chaves já chegam namespacadas por
 * tenant:usuário (OfflineSyncService), então o isolamento multi-tenant é
 * preservado dentro do mesmo banco.
 *
 * Erros PROPAGAM (nada de sucesso silencioso): quem enfileira só recebe
 * sucesso com a transação confirmada (tx.oncomplete).
 */
import type { StorageAdapter } from './offlineStorageAdapter.js';

const DB_NAME = 'birthhub360-offline';
const DB_VERSION = 1;
const STORE = 'kv';

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

export class IndexedDbStorageAdapter implements StorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB open falhou'));
        request.onblocked = () => reject(new Error('IndexedDB bloqueado por outra conexão'));
      }).catch((err) => {
        this.dbPromise = null;
        throw err;
      });
    }
    return this.dbPromise;
  }

  private async tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      let result: T;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request falhou'));
      // Só resolve no commit da transação: escrita confirmada de verdade.
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB tx falhou'));
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB tx abortada'));
    });
  }

  async getItem(key: string): Promise<string | null> {
    const value = await this.tx('readonly', (store) => store.get(key));
    return typeof value === 'string' ? value : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.tx('readwrite', (store) => store.put(value, key));
  }

  async removeItem(key: string): Promise<void> {
    await this.tx('readwrite', (store) => store.delete(key));
  }

  /** Enumera chaves com o prefixo (expurgo total multi-escopo no logout). */
  async listKeys(prefix: string): Promise<string[]> {
    const keys = await this.tx('readonly', (store) => store.getAllKeys());
    return keys.filter((k): k is string => typeof k === 'string' && k.startsWith(prefix));
  }
}
