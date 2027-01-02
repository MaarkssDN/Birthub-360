import { describe, expect, it, vi } from 'vitest';
import { BITRIX_SYNC_ROUTES, getBitrixSyncRoute } from './routes.js';
import { BitrixUnifiedSync, type BitrixSyncIntent } from './unifiedSync.js';

const base: BitrixSyncIntent = {
  route: 'push.record',
  organizationId: 'org-1',
  connectionId: 'conn-1',
  entityKey: 'lead:42',
  idempotencyKey: 'job-1',
};

describe('tabela de rotas Bitrix (caminho único)', () => {
  it('toda rota tem dono canônico e ids únicos', () => {
    const ids = BITRIX_SYNC_ROUTES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const route of BITRIX_SYNC_ROUTES) expect(route.canonicalOwner.length).toBeGreaterThan(0);
  });

  it('órfãos deprecated aparecem só como alias legado, nunca como dono', () => {
    for (const route of BITRIX_SYNC_ROUTES) {
      expect(route.canonicalOwner).not.toContain('paginatedExtractor');
      expect(route.canonicalOwner).not.toContain('src/lib/integrations/bitrix');
    }
    expect(getBitrixSyncRoute('pull.extraction').legacyAliases.join(' ')).toContain('paginatedExtractor');
    expect(getBitrixSyncRoute('push.activity').legacyAliases.join(' ')).toContain('syncActivityToBitrix.ts');
  });
});

describe('BitrixUnifiedSync', () => {
  it('sucesso: delega à porta da rota e devolve resultado tipado', async () => {
    const port = vi.fn(async () => ({ status: 'success' as const, data: { externalId: '99' } }));
    const sync = new BitrixUnifiedSync({ ports: { 'push.record': port } });
    const result = await sync.dispatch(base);
    expect(port).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'success', coalesced: false, data: { externalId: '99' } });
  });

  it('duplicado em voo (mesma idempotência) executa uma vez e coalesce', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const port = vi.fn(async () => {
      await gate;
      return { status: 'success' as const };
    });
    const onCoalesced = vi.fn();
    const sync = new BitrixUnifiedSync({ ports: { 'push.record': port }, observer: { onCoalesced } });
    const first = sync.dispatch(base);
    const second = sync.dispatch({ ...base });
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(port).toHaveBeenCalledTimes(1);
    expect(a.coalesced).toBe(false);
    expect(b.coalesced).toBe(true);
    expect(onCoalesced).toHaveBeenCalledTimes(1);
  });

  it('mesma conexão+rota serializa; conexão diferente roda em paralelo', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const port = vi.fn(async (intent: BitrixSyncIntent) => {
      order.push(`start:${intent.entityKey}`);
      if (intent.entityKey === 'lead:1') await gate;
      order.push(`end:${intent.entityKey}`);
      return { status: 'success' as const };
    });
    const sync = new BitrixUnifiedSync({ ports: { 'push.record': port } });
    const p1 = sync.dispatch({ ...base, entityKey: 'lead:1', idempotencyKey: 'a' });
    const p2 = sync.dispatch({ ...base, entityKey: 'lead:2', idempotencyKey: 'b' });
    const p3 = sync.dispatch({ ...base, connectionId: 'conn-2', entityKey: 'lead:3', idempotencyKey: 'c' });
    await vi.waitFor(() => expect(order).toContain('end:lead:3'));
    expect(order).not.toContain('start:lead:2'); // mesma conexão+rota: esperando
    release();
    await Promise.all([p1, p2, p3]);
    expect(order.indexOf('start:lead:2')).toBeGreaterThan(order.indexOf('end:lead:1'));
  });

  it('falha da porta nunca é silenciosa: resultado failed + observer', async () => {
    const onFailure = vi.fn();
    const sync = new BitrixUnifiedSync({
      ports: {
        'push.record': async () => {
          throw new Error('Bitrix respondeu 502');
        },
      },
      observer: { onFailure },
    });
    const result = await sync.dispatch(base);
    expect(result).toMatchObject({ status: 'failed', reason: 'Bitrix respondeu 502' });
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('parcial nunca vira sucesso (veredito do C62/C63 é respeitado)', async () => {
    const onPartial = vi.fn();
    const sync = new BitrixUnifiedSync({
      ports: {
        'pull.extraction': async () => ({
          status: 'partial' as const,
          reason: 'página vazia com next — retomável',
          resumable: true,
        }),
      },
      observer: { onPartial },
    });
    const result = await sync.dispatch({
      route: 'pull.extraction',
      organizationId: 'org-1',
      connectionId: 'conn-1',
      idempotencyKey: 'ext-1',
    });
    expect(result).toMatchObject({ status: 'partial', resumable: true });
    expect(onPartial).toHaveBeenCalledTimes(1);
  });

  it('rota sem porta registrada falha explicitamente (não no-op)', async () => {
    const sync = new BitrixUnifiedSync({ ports: {} });
    const result = await sync.dispatch(base);
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('sem porta registrada');
  });

  it('rota mutante sem idempotencyKey é recusada antes de executar', async () => {
    const port = vi.fn(async () => ({ status: 'success' as const }));
    const sync = new BitrixUnifiedSync({ ports: { 'push.record': port } });
    const result = await sync.dispatch({ ...base, idempotencyKey: undefined });
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('idempotencyKey');
    expect(port).not.toHaveBeenCalled();
  });

  it('intenção sem organização/conexão falha visível; leitura sem chave é aceita', async () => {
    const sync = new BitrixUnifiedSync({
      ports: { 'read.list': async () => ({ status: 'success' as const, data: [] }) },
    });
    const bad = await sync.dispatch({ route: 'read.list', organizationId: '', connectionId: 'conn-1' });
    expect(bad.status).toBe('failed');
    const ok = await sync.dispatch({ route: 'read.list', organizationId: 'org-1', connectionId: 'conn-1' });
    expect(ok.status).toBe('success');
  });

  it('observer quebrado não derruba nem mascara o resultado', async () => {
    const sync = new BitrixUnifiedSync({
      ports: {
        'push.record': async () => {
          throw new Error('boom');
        },
      },
      observer: {
        onFailure: () => {
          throw new Error('telemetria quebrada');
        },
      },
    });
    const result = await sync.dispatch(base);
    expect(result).toMatchObject({ status: 'failed', reason: 'boom' });
  });

  it('falha anterior não trava a fila da mesma conexão+rota', async () => {
    let calls = 0;
    const sync = new BitrixUnifiedSync({
      ports: {
        'push.record': async () => {
          calls += 1;
          if (calls === 1) throw new Error('primeira falhou');
          return { status: 'success' as const };
        },
      },
    });
    const first = await sync.dispatch({ ...base, idempotencyKey: 'x1' });
    const second = await sync.dispatch({ ...base, idempotencyKey: 'x2' });
    expect(first.status).toBe('failed');
    expect(second.status).toBe('success');
  });
});
