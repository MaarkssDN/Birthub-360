import { describe, expect, it } from 'vitest';
import { EncryptedStorageAdapter } from '../services/encryptedOfflineStorage.service.js';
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
});
