import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/queue/domainEventMesh.service.js', () => ({
  domainEventMesh: { publish: vi.fn().mockResolvedValue(undefined) },
}));
import { MobileCrm360ParityClient } from '../../../src/mobile/index.js';
import { reconcileOfflineFieldLevelMerge } from '../../../src/mobile/offline/sync.js';
import { OfflineSyncQueueService } from '../../../src/features/mobile/services/offlineSyncQueue.service.js';
import { LocalStorageAdapter } from '../../../src/features/mobile/services/offlineStorageAdapter.js';
import { EncryptedStorageAdapter } from '../../../src/features/mobile/services/encryptedOfflineStorage.service.js';
import { MobileEdgeAiService } from '../../../src/features/mobile/mobileEdgeAi.service.js';
import { sanitizeSentryMobileCrashEvent } from '../../../src/mobile/telemetry/sentry.js';
import { MobileTokenStorage } from '../../../src/mobile/security/storage.js';

/**
 * FIX-MOBILE-SYNC-20261215 (Navi 80) — tenant, offline e verdade de
 * sincronização. Dados 100% sintéticos.
 */
describe('[80 · Navi] verdade de sincronização mobile', () => {
  it('cliente CRM360 recusa tenant vazio sem chamar o transporte', async () => {
    const requestSpy = vi.fn().mockResolvedValue({});
    const client = new MobileCrm360ParityClient({ request: requestSpy });

    await expect(client.fetchOverview('   ')).rejects.toThrow(/tenantId é obrigatório/);
    await expect(client.fetchDealItems({ tenantId: '', leadId: 'lead-1' })).rejects.toThrow(
      /tenantId é obrigatório/,
    );
    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('board/produtos/documentos usam as rotas reais e limpam query vazia', async () => {
    const requestSpy = vi.fn().mockResolvedValue({});
    const client = new MobileCrm360ParityClient({ request: requestSpy });

    await client.fetchBoard({ tenantId: ' tenant-a ', funnel: ' vendas ', pipelineId: '  ' });
    await client.fetchProducts({ tenantId: 'tenant-a', search: ' licenças ' });
    await client.fetchDocuments({ tenantId: 'tenant-a' });

    expect(requestSpy).toHaveBeenNthCalledWith(1, {
      method: 'GET',
      path: '/api/crm/board',
      tenantId: 'tenant-a',
      query: { funnel: 'vendas' },
    });
    expect(requestSpy).toHaveBeenNthCalledWith(2, {
      method: 'GET',
      path: '/api/crm/products',
      tenantId: 'tenant-a',
      query: { q: 'licenças' },
    });
    // Sem leadId não há chave query alguma (nada de "leadId=undefined").
    expect(requestSpy).toHaveBeenNthCalledWith(3, {
      method: 'GET',
      path: '/api/crm/documents',
      tenantId: 'tenant-a',
    });
  });

  it('merge: objeto com mesmo conteúdo e outra referência não é mudança nem conflito', () => {
    type Fields = { tags: string[]; meta: { score: number } };
    const base = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields: { tags: ['a'], meta: { score: 1 } },
      fieldTimestamps: { tags: 100, meta: 100 },
    };
    const local = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields: { tags: ['a'], meta: { score: 2 } },
      fieldTimestamps: { tags: 100, meta: 300 },
    };
    const remote = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields: { tags: ['a', 'b'], meta: { score: 1 } },
      fieldTimestamps: { tags: 400, meta: 100 },
    };

    const merged = reconcileOfflineFieldLevelMerge({ base, local, remote });

    expect(merged.mergedFields).toEqual({ tags: ['a', 'b'], meta: { score: 2 } });
    expect(merged.unresolvedConflicts).toEqual([]);
    // Resultado não compartilha referência com os snapshots de entrada.
    merged.mergedFields.tags.push('x');
    expect(remote.fields.tags).toEqual(['a', 'b']);
  });

  it('merge: recusa tenant/id vazio, timestamp inválido e mudança sem relógio', () => {
    type Fields = { v: string };
    const ok = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields: { v: '0' } as Fields,
      fieldTimestamps: { v: 100 },
    };

    expect(() =>
      reconcileOfflineFieldLevelMerge({
        base: { ...ok, tenantId: '  ' },
        local: { ...ok, tenantId: '  ' },
        remote: { ...ok, tenantId: '  ' },
      }),
    ).toThrow(/fail-closed/);

    expect(() =>
      reconcileOfflineFieldLevelMerge({
        base: ok,
        local: { ...ok, fields: { v: 'L' }, fieldTimestamps: { v: Number.NaN } },
        remote: ok,
      }),
    ).toThrow(/Timestamp inválido/);

    expect(() =>
      reconcileOfflineFieldLevelMerge({
        base: ok,
        local: { ...ok, fields: { v: 'L' }, fieldTimestamps: {} },
        remote: ok,
      }),
    ).toThrow(/sem fieldTimestamp/);
  });

  it('fila em memória: exige tenant/idempotência, deduplica e isola contas', () => {
    const queue = new OfflineSyncQueueService();
    const mutation = {
      tenantId: 'tenant-a',
      idempotencyKey: 'nota-1',
      action: 'create-note',
      endpoint: '/api/crm/deals/lead-1/items',
      payload: { text: 'visita' },
    };

    const first = queue.enqueue(mutation);
    const replay = queue.enqueue({ ...mutation });
    // Mesma chave com payload diferente é colisão, não replay silencioso.
    expect(() => queue.enqueue({ ...mutation, payload: { text: 'outra' } })).toThrow(
      /já usada no tenant/,
    );
    // Endpoint absoluto recusado: replay offline nunca aponta para outro host.
    expect(() =>
      queue.enqueue({ ...mutation, idempotencyKey: 'x-1', endpoint: 'https://evil.example/api' }),
    ).toThrow(/caminho relativo/);
    expect(() =>
      queue.enqueue({ ...mutation, idempotencyKey: 'x-2', endpoint: '//evil.example/api' }),
    ).toThrow(/caminho relativo/);
    queue.enqueue({ ...mutation, tenantId: 'tenant-b' });

    expect(first.persistence).toBe('memory-only');
    expect(replay.id).toBe(first.id);
    expect(replay.payload).toEqual({ text: 'visita' });
    expect(queue.getQueue('tenant-a')).toHaveLength(1);
    expect(queue.getQueue('tenant-b')).toHaveLength(1);

    // Payload devolvido é cópia: mutar fora não corrompe a fila.
    replay.payload.text = 'corrompido';
    expect(queue.getQueue('tenant-a')[0]?.payload).toEqual({ text: 'visita' });

    expect(queue.clear('tenant-a')).toBe(1);
    expect(queue.getQueue('tenant-a')).toEqual([]);
    expect(queue.getQueue('tenant-b')).toHaveLength(1);

    expect(() => queue.enqueue({ ...mutation, tenantId: ' ' })).toThrow(/tenantId/);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      queue.enqueue({ ...mutation, idempotencyKey: 'circ-1', payload: circular }),
    ).toThrow(/JSON serializável/);
    expect(() => queue.enqueue({ ...mutation, idempotencyKey: '' })).toThrow(/idempotencyKey/);
    expect(() => queue.getQueue('')).toThrow(/tenantId/);
  });

  it('merge: Date compara/clona por valor e relógio avança em campo sem mudança', () => {
    const when = new Date('2026-12-15T12:00:00.000Z');
    const base = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields: { dueAt: when, name: 'a' },
      fieldTimestamps: { dueAt: 100, name: 100 },
    };
    const local = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields: { dueAt: new Date(when.getTime()), name: 'a' },
      fieldTimestamps: { dueAt: 500, name: 100 },
    };
    const remote = { ...base, fields: { dueAt: new Date(when.getTime()), name: 'a' } };

    const merged = reconcileOfflineFieldLevelMerge({ base, local, remote });

    expect(merged.unresolvedConflicts).toEqual([]);
    expect(merged.mergedFields.dueAt).toBeInstanceOf(Date);
    expect(merged.mergedFields.dueAt.getTime()).toBe(when.getTime());
    expect(merged.mergedFields.dueAt).not.toBe(when);
    // Touch local sem mudança de valor avança o relógio mesclado.
    expect(merged.mergedFieldTimestamps.dueAt).toBe(500);
  });

  it('merge: chave __proto__ de JSON não polui o protótipo do resultado', () => {
    const fields = JSON.parse('{"__proto__":{"polluted":true},"name":"a"}') as Record<
      string,
      unknown
    >;
    const snapshot = {
      id: 'lead-1',
      tenantId: 'tenant-a',
      fields,
      fieldTimestamps: { name: 100 },
    };

    const merged = reconcileOfflineFieldLevelMerge({
      base: snapshot,
      local: snapshot,
      remote: snapshot,
    });

    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.keys(merged.mergedFields)).toContain('__proto__');
  });

  it('adapter: quota no localStorage não devolve valor antigo nem ressuscita removido', () => {
    const backing = new Map<string, string>([['k', 'antigo']]);
    let failWrites = true;
    const fakeStorage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failWrites) throw new Error('QuotaExceededError');
        backing.set(k, v);
      },
      removeItem: (k: string) => backing.delete(k),
    };
    const originalWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { localStorage: fakeStorage };
    try {
      const adapter = new LocalStorageAdapter();
      // Escrita degradada (quota): leitura devolve o valor NOVO da memória,
      // nunca o 'antigo' que ficou no localStorage.
      adapter.setItem('k', 'novo');
      expect(adapter.getItem('k')).toBe('novo');
      // Remoção apaga os dois lados: nada ressuscita.
      adapter.removeItem('k');
      expect(adapter.getItem('k')).toBeNull();
      expect(backing.has('k')).toBe(false);
      // Escrita persistida limpa a cópia em memória degradada.
      adapter.setItem('k', 'memoria');
      failWrites = false;
      adapter.setItem('k', 'persistido');
      failWrites = true;
      backing.delete('k');
      expect(adapter.getItem('k')).toBeNull();
    } finally {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  it('storage cifrado: falha ao persistir a chave avisa em vez de perder a fila em silêncio', async () => {
    const g = globalThis as Record<string, unknown>;
    const originalIdb = g.indexedDB;
    // IndexedDB presente mas abertura sempre falha (quota/bloqueio).
    g.indexedDB = {
      open: () => {
        const req: Record<string, unknown> = {};
        queueMicrotask(() => (req.onerror as (() => void) | undefined)?.());
        return req;
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const backing = new Map<string, string>();
      const adapter = new EncryptedStorageAdapter({
        baseStorage: {
          getItem: (k: string) => backing.get(k) ?? null,
          setItem: (k: string, v: string) => void backing.set(k, v),
          removeItem: (k: string) => void backing.delete(k),
        },
      });
      await adapter.setItem('fila', 'nota-sintetica');
      // Na sessão funciona (chave em memória) e o valor gravado é cifrado.
      expect(backing.get('fila')).toMatch(/^bh360enc:v1:/);
      expect(await adapter.getItem('fila')).toBe('nota-sintetica');
      // Mas a não-persistência da chave é sinalizada, nunca silenciosa.
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('não persistida'));
    } finally {
      warn.mockRestore();
      g.indexedDB = originalIdb;
    }
  });

  it('edge AI: chave composta não colide entre tenants e fila exige tenant', async () => {
    const service = new MobileEdgeAiService();
    const briefing = {
      organizationId: 'a',
      dealId: 'b:c',
      companyName: 'Sintetica',
      targetContactName: 'Contato',
      targetContactRole: 'Cargo',
      meetingObjective: 'Objetivo',
      keyOpportunities: [],
      knownObjections: [],
      revOpsRisks: [],
      recommendedTalkingPoints: [],
    };
    await service.cacheVisitBriefing({ organizationId: 'a', dealId: 'b:c', briefing });
    // Tenant "a:b" + deal "c" gerava a MESMA chave "a:b:c" antes do escape.
    expect(
      await service.getVisitBriefing({ organizationId: 'a:b', dealId: 'c' }),
    ).toBeNull();
    const found = await service.getVisitBriefing({ organizationId: 'a', dealId: 'b:c' });
    expect(found?.companyName).toBe('Sintetica');
    // Retorno é cópia: mutar fora não corrompe o cache.
    if (found) found.companyName = 'Corrompida';
    expect(
      (await service.getVisitBriefing({ organizationId: 'a', dealId: 'b:c' }))?.companyName,
    ).toBe('Sintetica');
    await expect(
      service.queueOfflineTask({
        organizationId: '  ',
        sellerId: 'seller-1',
        taskType: 'NOTE_ENRICHMENT',
        payload: {},
      }),
    ).rejects.toThrow(/organizationId/);
    await expect(service.syncPendingOfflineTasks('')).rejects.toThrow(/organizationId/);
  });

  it('telemetria mobile: token/telefone/CNPJ e user.id não vazam no crash', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.assinatura-sintetica';
    const sanitized = sanitizeSentryMobileCrashEvent({
      message:
        `falha Bearer ${jwt} token=abc123 tel +55 11 98765-4321 ` +
        'cnpj 12.345.678/0001-90',
      user: { id: 'maria@clinica.com.br' },
      extra: { 'contato joao@empresa.com': 'ligar (11) 97654-3210' },
    });
    expect(sanitized.message).not.toContain(jwt);
    expect(sanitized.message).not.toContain('abc123');
    expect(sanitized.message).not.toContain('98765-4321');
    expect(sanitized.message).not.toContain('12.345.678/0001-90');
    expect(sanitized.message).toContain('[TOKEN_REDACTED]');
    expect(sanitized.message).toContain('[PHONE_REDACTED]');
    expect(sanitized.message).toContain('[CNPJ_REDACTED]');
    expect(sanitized.user?.id).toBe('[EMAIL_REDACTED]');
    expect(Object.keys(sanitized.extra ?? {})).toEqual(['contato [EMAIL_REDACTED]']);
    expect(Object.values(sanitized.extra ?? {})[0]).toContain('[PHONE_REDACTED]');
  });

  it('cofre mobile: scrub remove variantes legadas, preserva push e purge não para em falha', async () => {
    const backing = new Map<string, string>([
      ['bh360:access_token', 'x'],
      ['sessionToken', 'x'],
      ['app-jwt', 'x'],
      ['pushToken', 'device-1'],
      ['tema', 'dark'],
    ]);
    const fakeStorage = {
      get length() {
        return backing.size;
      },
      key: (i: number) => [...backing.keys()][i] ?? null,
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => void backing.set(k, v),
      removeItem: (k: string) => void backing.delete(k),
    } as unknown as Storage;
    const removed: string[] = [];
    const backend = {
      getItem: async () => null,
      setItem: async () => undefined,
      removeItem: async (k: string) => {
        removed.push(k);
        if (removed.length === 1) throw new Error('backend falhou');
      },
      clear: async () => undefined,
    };
    const storage = new MobileTokenStorage(backend, fakeStorage);
    expect(storage.isLocalStorageClean()).toBe(false);
    await expect(storage.purgeAll()).rejects.toThrow(/backend falhou/);
    // Mesmo com falha no primeiro token: tentou os dois e scrub rodou.
    expect(removed).toHaveLength(2);
    expect([...backing.keys()].sort()).toEqual(['pushToken', 'tema']);
    expect(storage.isLocalStorageClean()).toBe(true);
    await expect(storage.setAuthToken('   ')).rejects.toThrow(/vazio/);
  });
});
