/**
 * Contrato de armazenamento do subsistema offline e adaptador padrão em
 * localStorage com fallback em memória. Extraído de `offlineSync.service.ts`
 * para quebrar dependência circular com `encryptedOfflineStorage.service.ts`
 * (que envolve qualquer StorageAdapter com cifra AES-GCM).
 */

export interface StorageAdapter {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
}

/**
 * Adaptador somente-memória (fail-closed): usado quando WebCrypto não existe
 * e portanto não há como cifrar a fila offline. Nunca persiste em
 * localStorage — a fila vive só na sessão e não sobrevive a reload
 * (degradação declarada), em vez de gravar PII em texto claro.
 * `removeItem` também apaga eventual valor legado em localStorage da mesma
 * chave, para o purge de logout continuar eficaz nesse ambiente.
 */
export class MemoryOnlyStorageAdapter implements StorageAdapter {
  private memory = new Map<string, string>();

  getItem(key: string): string | null {
    return this.memory.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.memory.set(key, value);
  }

  removeItem(key: string): void {
    this.memory.delete(key);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // SecurityError ou restrições de sandbox: memória já foi limpa.
    }
  }
}

/**
 * Adaptador de armazenamento com fallback seguro para memória quando localStorage não estiver disponível.
 */
export class LocalStorageAdapter implements StorageAdapter {
  private inMemoryFallback = new Map<string, string>();
  /**
   * Chaves cuja última escrita só coube na memória (quota/sandbox). Para
   * elas a memória é a fonte mais nova: ler o localStorage devolveria o
   * valor ANTIGO como se fosse o atual — divergência silenciosa de sync.
   */
  private memoryIsNewer = new Set<string>();

  private localStorageOrNull(): Storage | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch {
      // SecurityError ou restrições de sandbox
    }
    return null;
  }

  getItem(key: string): string | null {
    if (this.memoryIsNewer.has(key)) {
      return this.inMemoryFallback.get(key) ?? null;
    }
    const storage = this.localStorageOrNull();
    if (storage) {
      try {
        const value = storage.getItem(key);
        if (value !== null) return value;
        // localStorage vazio mas há cópia em memória (escrita feita quando
        // ele estava indisponível): a cópia é o dado, não "ausente".
        return this.inMemoryFallback.get(key) ?? null;
      } catch {
        // cai para a memória abaixo
      }
    }
    return this.inMemoryFallback.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    const storage = this.localStorageOrNull();
    if (storage) {
      try {
        storage.setItem(key, value);
        // Escrita persistida é a mais nova: cópia em memória vira lixo
        // que ressuscitaria valor velho numa leitura degradada.
        this.inMemoryFallback.delete(key);
        this.memoryIsNewer.delete(key);
        return;
      } catch {
        // QuotaExceededError ou restrições de sandbox: memória assume e
        // passa a ser a fonte mais nova desta chave.
      }
    } catch (err) {
      // QuotaExceededError NÃO pode virar sucesso silencioso em memória:
      // propaga para quem enfileira saber que nada foi persistido.
      if (typeof window !== 'undefined' && window.localStorage) throw err;
    }
    this.inMemoryFallback.set(key, value);
    this.memoryIsNewer.add(key);
  }

  removeItem(key: string): void {
    // Remove dos DOIS lados sempre: apagar só do localStorage deixava a
    // cópia em memória ressuscitar o valor (ex.: purge de logout) numa
    // leitura degradada posterior.
    this.inMemoryFallback.delete(key);
    this.memoryIsNewer.delete(key);
    const storage = this.localStorageOrNull();
    if (storage) {
      try {
        storage.removeItem(key);
      } catch {
        // Ignora
      }
    }
  }
}
