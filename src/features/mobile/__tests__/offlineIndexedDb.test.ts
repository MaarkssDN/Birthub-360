// fake-indexeddb é dependência apenas do ambiente local de teste (não do
// repo): sem ele, a suíte é pulada em vez de quebrar o CI.
let hasFakeIdb = true;
try {
  // @ts-expect-error módulo opcional fora das dependências do repo
  await import('fake-indexeddb/auto');
} catch {
  hasFakeIdb = false;
}
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeBackoffMs,
  LocalStorageAdapter,
  OfflineSyncService,
} from '../offlineSync.service.js';
import { EncryptedStorageAdapter } from '../services/encryptedOfflineStorage.service.js';
import { IndexedDbStorageAdapter } from '../services/indexedDbStorage.service.js';

/** FIX-OFFLINE-2-20261215 — IndexedDB namespacado, migração sem perda, If-Match, backoff. */
describe.skipIf(!hasFakeIdb)('[85 · Bóris] offline IndexedDB/conflito/backoff', () => {
  let api: { request: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    window.localStorage.clear();
    api = { request: vi.fn().mockResolvedValue({ id: 'real-1' }) };
  });

  it('adaptador IndexedDB grava/lê/remove com transação confirmada', async () => {
    const idb = new IndexedDbStorageAdapter();
    await idb.setItem('k1', 'v1');
    expect(await idb.getItem('k1')).toBe('v1');
    await idb.removeItem('k1');
    expect(await idb.getItem('k1')).toBeNull();
  });

  it('fila cifrada em IndexedDB sobrevive a nova instância e respeita namespace de tenant', async () => {
    const mk = (tenantId: string) => new OfflineSyncService({
      storage: new EncryptedStorageAdapter({ baseStorage: new IndexedDbStorageAdapter() }),
      apiClient: api, autoSync: false, tenantId,
    });
    const a = mk('orgA:u1');
    await a.ready;
    await a.clearQueue();
    await a.enqueueCreateLead({ name: 'Lead IDB' });
    const a2 = mk('orgA:u1');
    await a2.ready;
    expect(a2.getPendingCount()).toBe(1);
    const b = mk('orgB:u2');
    await b.ready;
    expect(b.getQueue()).toEqual([]);
    a.destroy(); a2.destroy(); b.destroy();
  });

  it('migração localStorage -> IndexedDB sem perda (legado removido após gravar)', async () => {
    const legacy = new LocalStorageAdapter();
    const writer = new EncryptedStorageAdapter({ baseStorage: legacy });
    await writer.setItem('fila', 'conteudo-legado');
    const migrated = new EncryptedStorageAdapter({
      baseStorage: new IndexedDbStorageAdapter(), legacyStorage: legacy,
    });
    expect(await migrated.getItem('fila')).toBe('conteudo-legado');
    expect(await legacy.getItem('fila')).toBeNull();
    expect(await migrated.getItem('fila')).toBe('conteudo-legado');
  });

  it('enqueueUpdateLead com baseVersion envia If-Match (optimistic lock)', async () => {
    const s = new OfflineSyncService({
      storage: new LocalStorageAdapter(), apiClient: api, autoSync: false, tenantId: 'orgA:u1',
    });
    await s.ready;
    s.setOnlineState(true);
    await s.enqueueUpdateLead('lead-9', { status: 'X' }, 'v42');
    await s.syncQueue();
    expect(api.request).toHaveBeenCalledWith(expect.objectContaining({
      headers: expect.objectContaining({ 'If-Match': 'v42' }),
    }));
    s.destroy();
  });

  it('backoff exponencial com teto e item não reenviado antes do prazo', async () => {
    expect(computeBackoffMs(1)).toBeGreaterThanOrEqual(1000);
    expect(computeBackoffMs(1)).toBeLessThan(2000);
    expect(computeBackoffMs(20)).toBeLessThanOrEqual(301_000);
    const s = new OfflineSyncService({
      storage: new LocalStorageAdapter(), apiClient: api, autoSync: false, tenantId: 'orgA:u1',
    });
    await s.ready;
    s.setOnlineState(true);
    await s.enqueueCreateLead({ name: 'Retry' });
    api.request.mockRejectedValueOnce(Object.assign(new Error('status 503'), { status: 503 }));
    await s.syncQueue();
    const item = s.getQueue()[0];
    expect(item.status).toBe('pending');
    expect(item.nextRetryAt).toBeGreaterThan(Date.now());
    api.request.mockClear();
    await s.syncQueue({ respectBackoff: true });
    expect(api.request).not.toHaveBeenCalled();
    s.destroy();
  });
});
