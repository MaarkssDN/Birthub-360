import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isConflictError,
  isTransientNetworkError,
  LocalStorageAdapter,
  OfflineSyncService,
  type StorageAdapter,
} from '../offlineSync.service.js';

/** FIX-OFFLINE-TENANT-20261215 — namespace de tenant, conflito 409, verdade de persistência. */
describe('[85 · Bóris] offline tenant/conflito/persistência', () => {
  let storage: LocalStorageAdapter;
  let api: { request: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    window.localStorage.clear();
    storage = new LocalStorageAdapter();
    api = { request: vi.fn().mockResolvedValue({ id: 'real-1' }) };
  });

  function svc(tenantId?: string) {
    return new OfflineSyncService({ storage, apiClient: api, autoSync: false, tenantId });
  }

  it('troca de escopo quarentena a fila do outro tenant (nunca envia sob outra conta)', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    await s.enqueueCreateLead({ name: 'Lead A' });
    await s.setTenantScope('orgB:user2');
    expect(s.getQueue()).toEqual([]);
    const r = await s.syncQueue();
    expect(api.request).not.toHaveBeenCalled();
    expect(r.succeeded).toBe(0);
    // volta ao escopo A: item continua lá e sincroniza
    await s.setTenantScope('orgA:user1');
    expect(s.getPendingCount()).toBe(1);
    s.setOnlineState(true);
    const r2 = await s.syncQueue();
    expect(r2.succeeded).toBe(1);
    s.destroy();
  });

  it('item legado sem dono não é enviado sob sessão com escopo', async () => {
    const legacy = svc(undefined);
    await legacy.ready;
    await legacy.enqueueCreateLead({ name: 'Legado' });
    await legacy.setTenantScope('orgA:user1');
    legacy.setOnlineState(true);
    await legacy.syncQueue();
    expect(api.request).not.toHaveBeenCalled();
    legacy.destroy();
  });

  it('409 vira conflito preservado (não failed, não descartado) e resolveConflict reenvia', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    s.setOnlineState(true);
    const item = await s.enqueueCreateLead({ name: 'Conflito' });
    api.request.mockRejectedValueOnce(Object.assign(new Error('status 409'), { status: 409 }));
    const r = await s.syncQueue();
    expect(r.failed).toBe(1);
    expect(s.getConflictItems().map((i) => i.id)).toEqual([item.id]);
    expect(s.getStats().conflict).toBe(1);
    const r2 = await s.resolveConflict(item.id);
    expect(r2.succeeded).toBe(1);
    expect(s.getQueue()).toEqual([]);
    s.destroy();
  });

  it('classifica transitório por status HTTP (408/429/5xx) e conflito 409', () => {
    expect(isTransientNetworkError({ status: 429 })).toBe(true);
    expect(isTransientNetworkError({ status: 503 })).toBe(true);
    expect(isTransientNetworkError({ status: 400 })).toBe(false);
    expect(isConflictError({ status: 409 })).toBe(true);
    expect(isTransientNetworkError({ status: 409 })).toBe(false);
  });

  it('enqueue só tem sucesso com persistência confirmada; falha faz rollback e lança', async () => {
    const failing: StorageAdapter = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => undefined,
    };
    const s = new OfflineSyncService({ storage: failing, apiClient: api, autoSync: false, tenantId: 'orgA:u1' });
    await s.ready;
    await expect(s.enqueueCreateLead({ name: 'Sem espaço' })).rejects.toThrow('QuotaExceededError');
    expect(s.getQueue()).toEqual([]);
    s.destroy();
  });

  it('LocalStorageAdapter propaga QuotaExceededError em vez de fingir sucesso em memória', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    expect(() => storage.setItem('k', 'v')).toThrow('QuotaExceededError');
    spy.mockRestore();
  });
});

describe('[85 · Bóris] DLQ/retenção da fila offline', () => {
  it('purgeExpiredFailed remove failed antigo, preserva conflito e recente', async () => {
    window.localStorage.clear();
    const api = { request: vi.fn() };
    const s = new OfflineSyncService({
      storage: new LocalStorageAdapter(), apiClient: api, autoSync: false, tenantId: 'orgA:u1',
    });
    await s.ready;
    s.setOnlineState(true);
    await s.enqueueCreateLead({ name: 'Velho' });
    await s.enqueueCreateLead({ name: 'Conflito' });
    await s.enqueueCreateLead({ name: 'Recente' });
    const q = s.getQueue();
    q[0].status = 'failed'; q[0].timestamp = Date.now() - 40 * 24 * 3600 * 1000;
    q[1].status = 'conflict'; q[1].timestamp = Date.now() - 40 * 24 * 3600 * 1000;
    q[2].status = 'failed';
    expect(s.getDeadLetterItems()).toHaveLength(3);
    expect(await s.purgeExpiredFailed()).toBe(1);
    expect(s.getQueue().map((i) => i.status).sort()).toEqual(['conflict', 'failed']);
    s.destroy();
  });

  it('inicialização expurga failed >30d sem chamada manual, preserva conflito', async () => {
    window.localStorage.clear();
    const storage = new LocalStorageAdapter();
    const old = Date.now() - 40 * 24 * 3600 * 1000;
    const seed = [
      { id: 'velho', type: 'CREATE_LEAD', endpoint: '/leads', method: 'POST', payload: { name: 'Velho' }, timestamp: old, status: 'failed', retryCount: 3, maxRetries: 3, tenantScope: 'orgA:u1' },
      { id: 'conflito', type: 'CREATE_LEAD', endpoint: '/leads', method: 'POST', payload: { name: 'Conflito' }, timestamp: old, status: 'conflict', retryCount: 0, maxRetries: 3, tenantScope: 'orgA:u1' },
      { id: 'recente', type: 'CREATE_LEAD', endpoint: '/leads', method: 'POST', payload: { name: 'Recente' }, timestamp: Date.now(), status: 'failed', retryCount: 3, maxRetries: 3, tenantScope: 'orgA:u1' },
    ];
    await storage.setItem('birthhub_offline_sync_queue_v1:orgA:u1', JSON.stringify(seed));
    const s = new OfflineSyncService({
      storage, apiClient: { request: vi.fn() }, autoSync: false, tenantId: 'orgA:u1',
    });
    await s.ready;
    expect(s.getQueue().map((i) => i.id).sort()).toEqual(['conflito', 'recente']);
    s.destroy();
  });
});

describe('[85 · Bóris] quarentena de fila corrompida', () => {
  it('JSON inválido vai para quarentena namespacada em vez de sumir', async () => {
    window.localStorage.clear();
    const storage = new LocalStorageAdapter();
    await storage.setItem('birthhub_offline_sync_queue_v1:orgA:u1', '{corrompido');
    const s = new OfflineSyncService({
      storage, apiClient: { request: vi.fn() }, autoSync: false, tenantId: 'orgA:u1',
    });
    await s.ready;
    expect(s.getQueue()).toEqual([]);
    const keys = Object.keys(window.localStorage);
    const quarantine = keys.find((k) => k.includes(':quarantine:'));
    expect(quarantine).toBeTruthy();
    expect(window.localStorage.getItem(quarantine as string)).toBe('{corrompido');
    s.destroy();
  });
});

describe('sanitizePayload — credenciais nunca persistem na fila', () => {
  it('redige chaves de credencial e preserva campos legítimos', async () => {
    const { sanitizePayload } = await import('../offlineSync.service');
    const out = sanitizePayload({
      nome: 'Lead', shipping: 'retirada', pinned: true,
      privateKey: 'x', passwd: 'y', bearerToken: 'z', sessionCookie: 'c',
      client_credential: 'k', cvv: '123', user_pin: '9999',
      nested: { apiKey: 'a', cidade: 'SP' },
    }) as Record<string, unknown>;
    expect(out.nome).toBe('Lead');
    expect(out.shipping).toBe('retirada');
    expect(out.pinned).toBe(true);
    for (const k of ['privateKey','passwd','bearerToken','sessionCookie','client_credential','cvv','user_pin']) {
      expect(out[k]).toBe('[REDACTED]');
    }
    expect((out.nested as Record<string, unknown>).apiKey).toBe('[REDACTED]');
    expect((out.nested as Record<string, unknown>).cidade).toBe('SP');
  });
});

describe('teto da fila offline (fail-closed)', () => {
  it('enqueue além do teto lança OFFLINE_QUEUE_FULL e não perde os itens existentes', async () => {
    const svc = new OfflineSyncService({
      storage: new LocalStorageAdapter(), autoSync: false, maxQueueItems: 2, tenantId: 'orgCap:u1',
    });
    await svc.ready;
    await svc.enqueueCreateLead({ nome: 'A' } as never);
    await svc.enqueueCreateLead({ nome: 'B' } as never);
    await expect(svc.enqueueCreateLead({ nome: 'C' } as never)).rejects.toThrow(/OFFLINE_QUEUE_FULL/);
    expect(svc.getPendingCount()).toBe(2);
  });
});

describe('dependente de pai em conflito', () => {
  it('filho vira failed visível em vez de pending bloqueado para sempre', async () => {
    window.localStorage.clear();
    const api = { request: vi.fn() };
    const s = new OfflineSyncService({
      storage: new LocalStorageAdapter(), apiClient: api, autoSync: false, tenantId: 'orgDep:u1',
    });
    await s.ready;
    const parent = await s.enqueueCreateLead({ name: 'Pai' } as never);
    const child = await s.enqueueCreateNote(parent.temporaryId!, { texto: 'nota' } as never);
    api.request.mockRejectedValue(Object.assign(new Error('status 409'), { status: 409 }));
    s.setOnlineState(true);
    await s.syncQueue();
    const q = s.getQueue();
    expect(q.find((i) => i.id === parent.id)?.status).toBe('conflict');
    expect(q.find((i) => i.id === child.id)?.status).toBe('failed');
    expect(s.getDeadLetterItems().some((i) => i.id === child.id)).toBe(true);
    s.destroy();
  });
});
