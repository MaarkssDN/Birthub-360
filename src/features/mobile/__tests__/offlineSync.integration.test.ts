import { beforeEach, describe, expect, it } from 'vitest';
import {
  LocalStorageAdapter,
  OfflineSyncService,
  type ApiClientAdapter,
  type StorageAdapter,
} from '../offlineSync.service.js';
import { offlineScopeGuard } from '../offlineScopeGuard.js';

/**
 * Integração sintética ponta a ponta (API efêmera em memória, sem dados de
 * produção): offline → online, replay deduplicado por idempotencyKey,
 * troca de tenant com quarentena e conflito 409 resolvido com versão.
 * O "servidor" deduplica por (tenant da sessão, X-Idempotency-Key) e exige
 * precondição de versão em update — o contrato que o cliente assume.
 */
class EphemeralApi implements ApiClientAdapter {
  tenant = 'orgA:user1';
  online = true;
  created = new Map<string, { id: string; version: number; payload: unknown }>();
  private dedup = new Map<string, { id: string }>();
  private seq = 0;

  async request<T = unknown>(params: {
    endpoint: string;
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
  }): Promise<T> {
    if (!this.online) throw new Error('Failed to fetch');
    const key = `${this.tenant}:${params.headers?.['X-Idempotency-Key'] ?? ''}`;
    const seen = this.dedup.get(key);
    if (seen) return seen as T;

    if (params.method === 'POST') {
      const id = `real-${++this.seq}`;
      this.created.set(id, { id, version: 1, payload: params.body });
      this.dedup.set(key, { id });
      return { id } as T;
    }

    // PUT /api/leads/:id com precondição de versão quando informada.
    const id = params.endpoint.split('/').at(-1) ?? '';
    const current = this.created.get(id);
    if (!current) throw Object.assign(new Error('status 404'), { status: 404 });
    const expected = params.headers?.['X-Entity-Version'];
    if (expected !== undefined && Number(expected) !== current.version) {
      throw Object.assign(new Error('status 409'), { status: 409 });
    }
    if (expected === undefined && current.version > 1) {
      // Edição concorrente já aconteceu: sem versão, conflito.
      throw Object.assign(new Error('status 409'), { status: 409 });
    }
    current.version++;
    current.payload = params.body;
    this.dedup.set(key, { id });
    return { id } as T;
  }
}

describe('[MEF-20261219-0001] integração offline→online/tenant/replay/conflito', () => {
  beforeEach(() => {
    // Guarda ID223 nasce fechada; neste recorte o vínculo é o tenantScope.
    offlineScopeGuard.release(offlineScopeGuard.currentToken());
  });

  it('offline enfileira, online sincroniza uma vez e replay não duplica', async () => {
    window.localStorage.clear();
    const api = new EphemeralApi();
    const storage: StorageAdapter = new LocalStorageAdapter();
    const s = new OfflineSyncService({
      storage,
      apiClient: api,
      autoSync: false,
      tenantId: 'orgA:user1',
    });
    await s.ready;

    api.online = false;
    s.setOnlineState(false);
    await s.enqueueCreateLead({ name: 'Lead sintético' });
    const offlineResult = await s.syncQueue();
    expect(offlineResult.succeeded).toBe(0);
    expect(api.created.size).toBe(0);

    api.online = true;
    s.setOnlineState(true);
    const onlineResult = await s.syncQueue();
    expect(onlineResult.succeeded).toBe(1);
    expect(api.created.size).toBe(1);
    expect(s.getQueue()).toEqual([]);

    // Novo serviço sobre o mesmo storage (reinício): nada ressuscita.
    const restarted = new OfflineSyncService({
      storage,
      apiClient: api,
      autoSync: false,
      tenantId: 'orgA:user1',
    });
    await restarted.ready;
    expect(restarted.getPendingCount()).toBe(0);
    const replay = await restarted.syncQueue();
    expect(replay.succeeded).toBe(0);
    expect(api.created.size).toBe(1);
    s.destroy();
    restarted.destroy();
  });

  it('troca de tenant quarentena e conflito só resolve com versão', async () => {
    window.localStorage.clear();
    const api = new EphemeralApi();
    const s = new OfflineSyncService({
      storage: new LocalStorageAdapter(),
      apiClient: api,
      autoSync: false,
      tenantId: 'orgA:user1',
    });
    await s.ready;
    s.setOnlineState(true);

    const created = await s.enqueueCreateLead({ name: 'Base' });
    await s.syncQueue();
    const realId = [...api.created.keys()][0];
    expect(created.temporaryId).toBeTruthy();

    // Edição concorrente no servidor (versão 1 → 2) fora do cliente.
    const serverCopy = api.created.get(realId);
    if (serverCopy) serverCopy.version = 2;

    await s.enqueueUpdateLead(realId, { name: 'Edição offline' });
    const conflicted = await s.syncQueue();
    expect(conflicted.failed).toBe(1);
    expect(s.getConflictItems()).toHaveLength(1);
    // Sem versão: não sobrescreve.
    const noVersion = await s.resolveConflict(s.getConflictItems()[0].id);
    expect(noVersion.succeeded).toBe(0);
    expect(api.created.get(realId)?.version).toBe(2);
    // Com a versão atual: aplica uma vez (versão 2 → 3).
    const resolved = await s.resolveConflict(s.getConflictItems()[0].id, { version: '2' });
    expect(resolved.succeeded).toBe(1);
    expect(api.created.get(realId)?.version).toBe(3);

    // Item pendente de A nunca sai sob a sessão de B.
    await s.enqueueCreateLead({ name: 'Só de A' });
    api.tenant = 'orgB:user2';
    await s.setTenantScope('orgB:user2');
    const underB = await s.syncQueue();
    expect(underB.succeeded).toBe(0);
    expect(api.created.size).toBe(1);
    s.destroy();
  });
});
