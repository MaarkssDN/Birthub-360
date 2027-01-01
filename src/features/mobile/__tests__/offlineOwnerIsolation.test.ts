/**
 * Isolamento entre contas no mesmo dispositivo (ID223, achado Sasha 88):
 * item pendente da conta A nunca é enviado sob login da conta B — nem após
 * logout sem expurgo, sessão expirada ou item legado sem dono — e expurgo
 * tardio da sessão anterior não apaga itens já enfileirados por B.
 * Controle negativo: remover o vínculo de dono no sync faz estes testes
 * falharem (o item de A seria enviado sob a sessão de B).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStorageAdapter, OfflineSyncService } from '../offlineSync.service.js';
import { offlineScopeGuard } from '../offlineScopeGuard.js';

const QUEUE_KEY = 'test_owner_queue';
const ID_MAP_KEY = 'test_owner_id_map';

function loginAs(userId: string): void {
  const token = offlineScopeGuard.invalidate();
  offlineScopeGuard.release(token, userId);
}

function makeService(request: ReturnType<typeof vi.fn>): OfflineSyncService {
  const service = new OfflineSyncService({
    storage: new LocalStorageAdapter(),
    apiClient: { request } as never,
    autoSync: false,
    storageKey: QUEUE_KEY,
    idMapKey: ID_MAP_KEY,
  });
  service.setOnlineState(true);
  return service;
}

describe('Isolamento de dono da fila offline (A→B)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    offlineScopeGuard.invalidate();
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('item de A não drena sob login de B; item de B drena normalmente', async () => {
    const request = vi.fn(async () => ({ id: 'real_1' }));
    const service = makeService(request);
    await service.ready;

    loginAs('user-a');
    const itemA = await service.enqueueCreateLead({ name: 'Lead da conta A' });
    expect(itemA.ownerId).toBe('user-a');

    // Logout sem expurgo (timeout/crash/sessão expirada) e login de B.
    offlineScopeGuard.invalidate();
    loginAs('user-b');

    const resultB = await service.syncQueue();
    expect(request).not.toHaveBeenCalled();
    expect(resultB.succeeded).toBe(0);
    expect(service.getQueue().map((i) => i.id)).toContain(itemA.id);

    const itemB = await service.enqueueCreateLead({ name: 'Lead da conta B' });
    expect(itemB.ownerId).toBe('user-b');
    const resultB2 = await service.syncQueue();
    expect(request).toHaveBeenCalledTimes(1);
    expect(resultB2.succeeded).toBe(1);
    // Item de A segue em quarentena, não enviado nem apagado.
    expect(service.getQueue().map((i) => i.id)).toEqual([itemA.id]);

    service.destroy();
  });

  it('item legado sem dono não sai sob sessão identificada', async () => {
    const legacy = [
      {
        id: 'op_legacy',
        idempotencyKey: 'legacy-key',
        type: 'CREATE_LEAD',
        endpoint: '/leads',
        method: 'POST',
        payload: { name: 'Legado sem dono' },
        timestamp: Date.now(),
        status: 'pending',
        retryCount: 0,
        maxRetries: 3,
      },
    ];
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(legacy));

    const request = vi.fn(async () => ({ id: 'real_2' }));
    const service = makeService(request);
    await service.ready;

    loginAs('user-b');
    const result = await service.syncQueue();
    expect(request).not.toHaveBeenCalled();
    expect(result.succeeded).toBe(0);
    expect(service.getQueue()).toHaveLength(1);

    service.destroy();
  });

  it('expurgo tardio da sessão anterior não apaga a fila da sessão nova', async () => {
    const request = vi.fn(async () => ({ id: 'real_3' }));
    const service = makeService(request);
    await service.ready;

    loginAs('user-a');
    const itemA = await service.enqueueCreateLead({ name: 'Lead da conta A' });

    // Logout de A dispara expurgo; antes de ele concluir, B já logou.
    offlineScopeGuard.invalidate();
    const purge = service.clearQueue();
    loginAs('user-b');
    await purge;

    expect(service.getQueue().map((i) => i.id)).toContain(itemA.id);

    const itemB = await service.enqueueCreateLead({ name: 'Lead da conta B' });
    const result = await service.syncQueue();
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.succeeded).toBe(1);
    expect(service.getQueue().map((i) => i.id)).toEqual([itemA.id]);
    expect(itemB.ownerId).toBe('user-b');

    service.destroy();
  });

  it('expurgo invocado já sob sessão B remove só itens de B e preserva quarentena de A', async () => {
    const request = vi.fn(async () => ({ id: 'real_4' }));
    const service = makeService(request);
    await service.ready;

    loginAs('user-a');
    const itemA = await service.enqueueCreateLead({ name: 'Lead da conta A' });
    offlineScopeGuard.invalidate();
    loginAs('user-b');
    await service.enqueueCreateLead({ name: 'Lead da conta B' });

    await service.clearQueue();
    expect(service.getQueue().map((i) => i.id)).toEqual([itemA.id]);

    // Expurgo total continua sendo o do logout (guarda invalidada).
    offlineScopeGuard.invalidate();
    await service.clearQueue();
    expect(service.getQueue()).toHaveLength(0);

    service.destroy();
  });
});
