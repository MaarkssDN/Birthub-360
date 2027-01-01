import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isConflictError,
  isTransientNetworkError,
  LocalStorageAdapter,
  OfflineSyncService,
  type StorageAdapter,
} from '../offlineSync.service.js';
import { offlineScopeGuard } from '../offlineScopeGuard.js';

/** FIX-OFFLINE-TENANT-20261215 — namespace de tenant, conflito 409, verdade de persistência. */
describe('[85 · Bóris] offline tenant/conflito/persistência', () => {
  let storage: LocalStorageAdapter;
  let api: { request: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    // Guarda ID223 nasce fechada; neste recorte o vínculo é o tenantScope.
    offlineScopeGuard.release(offlineScopeGuard.currentToken());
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

  it('409 vira conflito preservado e só reenvia com versão/ETag (precondição)', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    s.setOnlineState(true);
    const item = await s.enqueueCreateLead({ name: 'Conflito' });
    api.request.mockRejectedValueOnce(Object.assign(new Error('status 409'), { status: 409 }));
    const r = await s.syncQueue();
    expect(r.failed).toBe(1);
    expect(s.getConflictItems().map((i) => i.id)).toEqual([item.id]);
    expect(s.getStats().conflict).toBe(1);
    // Sem versão/ETag: preserva o conflito e não reenvia.
    const callsBefore = api.request.mock.calls.length;
    const rSemVersao = await s.resolveConflict(item.id);
    expect(rSemVersao.succeeded).toBe(0);
    expect(api.request.mock.calls.length).toBe(callsBefore);
    expect(s.getConflictItems().map((i) => i.id)).toEqual([item.id]);
    // Com versão decidida: reenvia com precondição e mesma idempotencyKey.
    const r2 = await s.resolveConflict(item.id, { version: '7', etag: '"v7"' });
    expect(r2.succeeded).toBe(1);
    expect(s.getQueue()).toEqual([]);
    const lastCall = api.request.mock.calls.at(-1)?.[0] as {
      headers: Record<string, string>;
    };
    expect(lastCall.headers['If-Match']).toBe('"v7"');
    expect(lastCall.headers['X-Entity-Version']).toBe('7');
    expect(lastCall.headers['X-Idempotency-Key']).toBe(item.idempotencyKey);
    s.destroy();
  });

  it('sessão suspensa (sem organização) não enfileira nem sincroniza; retoma ao ligar escopo', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    await s.enqueueCreateLead({ name: 'Antes' });
    await s.setTenantScope(null);
    expect(s.isSyncSuspended()).toBe(true);
    await expect(s.enqueueCreateLead({ name: 'Sem dono' })).rejects.toThrow(/suspensa/);
    s.setOnlineState(true);
    const r = await s.syncQueue();
    expect(r.succeeded).toBe(0);
    expect(api.request).not.toHaveBeenCalled();
    await s.setTenantScope('orgA:user1');
    expect(s.isSyncSuspended()).toBe(false);
    expect(s.getPendingCount()).toBe(1);
    const r2 = await s.syncQueue();
    expect(r2.succeeded).toBe(1);
    s.destroy();
  });

  it('falha ao persistir confirmação mantém item pending com a mesma chave (sem sucesso falso)', async () => {
    const backing = new Map<string, string>();
    const flaky: StorageAdapter = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
      removeItem: (k) => {
        backing.delete(k);
      },
    };
    const s = new OfflineSyncService({
      storage: flaky,
      apiClient: api,
      autoSync: false,
      tenantId: 'orgA:u1',
    });
    await s.ready;
    s.setOnlineState(true);
    const item = await s.enqueueCreateLead({ name: 'Replay' });
    // Servidor responde, mas a confirmação local não persiste.
    const original = flaky.setItem.bind(flaky);
    let writes = 0;
    flaky.setItem = (k, v) => {
      writes++;
      // escrita 1 = persistência pré-envio (ok); escrita 2 = confirmação (falha)
      if (writes > 1) throw new Error('QuotaExceededError');
      original(k, v);
    };
    const r = await s.syncQueue();
    expect(r.succeeded).toBe(0);
    expect(s.getPendingCount()).toBe(1);
    expect(s.getQueue()[0].idempotencyKey).toBe(item.idempotencyKey);
    // Recarga/recuperação: replay com a MESMA chave.
    flaky.setItem = original;
    const r2 = await s.syncQueue();
    expect(r2.succeeded).toBe(1);
    const keys = api.request.mock.calls.map(
      (c) => (c[0] as { headers: Record<string, string> }).headers['X-Idempotency-Key'],
    );
    expect(keys).toEqual([item.idempotencyKey, item.idempotencyKey]);
    s.destroy();
  });

  it('troca de escopo durante requisição em voo não polui o novo escopo', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    s.setOnlineState(true);
    await s.enqueueCreateLead({ name: 'Em voo' });
    let resolveApi!: (v: unknown) => void;
    api.request.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveApi = resolve;
      }),
    );
    const syncing = s.syncQueue();
    await vi.waitFor(() => expect(api.request).toHaveBeenCalledTimes(1));
    await s.setTenantScope('orgB:user2');
    resolveApi({ id: 'real-a' });
    const r = await syncing;
    expect(r.succeeded).toBe(0);
    expect(s.getQueue()).toEqual([]);
    // Volta ao escopo A: item preservado e sincroniza com a mesma chave.
    await s.setTenantScope('orgA:user1');
    expect(s.getPendingCount()).toBe(1);
    const r2 = await s.syncQueue();
    expect(r2.succeeded).toBe(1);
    s.destroy();
  });

  it('setTenantScope concorrente é serializado e a última chamada vence', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    await Promise.all([
      s.setTenantScope('orgB:user2'),
      s.setTenantScope('orgC:user3'),
      s.setTenantScope('orgA:user1'),
    ]);
    expect(s.getTenantScope()).toBe('orgA:user1');
    expect(s.isSyncSuspended()).toBe(false);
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
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    const s = new OfflineSyncService({
      storage: failing,
      apiClient: api,
      autoSync: false,
      tenantId: 'orgA:u1',
    });
    await s.ready;
    await expect(s.enqueueCreateLead({ name: 'Sem espaço' })).rejects.toThrow('QuotaExceededError');
    expect(s.getQueue()).toEqual([]);
    s.destroy();
  });

  it('LocalStorageAdapter propaga QuotaExceededError em vez de fingir sucesso em memória', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => storage.setItem('k', 'v')).toThrow('QuotaExceededError');
    spy.mockRestore();
  });

  it('expurgo de logout é total multi-escopo mesmo se setTenantScope(null) rodar antes (B1)', async () => {
    const s = svc('orgA:user1');
    await s.ready;
    await s.enqueueCreateLead({ name: 'Lead A' });
    await s.setTenantScope('orgB:user1');
    await s.enqueueCreateLead({ name: 'Lead B' });
    expect(window.localStorage.getItem('birthhub_offline_sync_queue_v1:orgA:user1')).not.toBeNull();
    // Ordem adversa: efeito signed-out desliga o escopo antes do expurgo.
    offlineScopeGuard.invalidate();
    await s.setTenantScope(null);
    await s.clearQueue();
    const remaining = Object.keys(window.localStorage).filter((k) =>
      k.startsWith('birthhub_offline_'),
    );
    expect(remaining).toEqual([]);
    s.destroy();
  });

  it('expurgo sob sessão ativa remove só itens do dono vigente; logout remove tudo', async () => {
    const token = offlineScopeGuard.invalidate();
    offlineScopeGuard.release(token, 'user1');
    const s = svc('orgA:user1');
    await s.ready;
    await s.enqueueCreateLead({ name: 'Do dono' });
    const other = await s.enqueueCreateLead({ name: 'De outro dono' });
    other.ownerId = 'user2';
    await s.clearQueue();
    expect(s.getQueue().map((i) => i.payload)).toEqual([{ name: 'De outro dono' }]);
    offlineScopeGuard.invalidate();
    await s.clearQueue();
    expect(s.getQueue()).toEqual([]);
    expect(window.localStorage.getItem('birthhub_offline_sync_queue_v1:orgA:user1')).toBeNull();
    s.destroy();
  });
});
