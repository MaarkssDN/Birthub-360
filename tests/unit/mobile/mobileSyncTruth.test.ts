import { describe, expect, it, vi } from 'vitest';
import { MobileCrm360ParityClient } from '../../../src/mobile/index.js';
import { reconcileOfflineFieldLevelMerge } from '../../../src/mobile/offline/sync.js';
import { OfflineSyncQueueService } from '../../../src/features/mobile/services/offlineSyncQueue.service.js';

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
      query: { funnel: 'vendas', pipelineId: undefined },
    });
    expect(requestSpy).toHaveBeenNthCalledWith(2, {
      method: 'GET',
      path: '/api/crm/products',
      tenantId: 'tenant-a',
      query: { q: 'licenças' },
    });
    expect(requestSpy).toHaveBeenNthCalledWith(3, {
      method: 'GET',
      path: '/api/crm/documents',
      tenantId: 'tenant-a',
      query: { leadId: undefined },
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
    const replay = queue.enqueue({ ...mutation, payload: { text: 'outra' } });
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
    expect(() => queue.enqueue({ ...mutation, idempotencyKey: '' })).toThrow(/idempotencyKey/);
    expect(() => queue.getQueue('')).toThrow(/tenantId/);
  });
});
