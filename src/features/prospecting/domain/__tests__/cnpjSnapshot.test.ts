import { describe, expect, it } from 'vitest';
import {
  isValidCompetencia,
  isValidUf,
  retentionPlan,
  rollbackSnapshot,
  runSnapshotRoutine,
  validateSnapshot,
  type SnapshotRecord,
  type SnapshotStore,
} from '../cnpjSnapshot.js';

function memoryStore(initial: SnapshotRecord[] = []): SnapshotStore & { records: Map<string, SnapshotRecord> } {
  const records = new Map(initial.map((r) => [r.id, { ...r }]));
  return {
    records,
    async getActive() {
      return [...records.values()].find((r) => r.publicationSlot === 'CNPJ_ACTIVE') ?? null;
    },
    async list() {
      return [...records.values()];
    },
    async save(record) {
      records.set(record.id, { ...record });
    },
    async publishAtomically(nextId, previousId) {
      const next = records.get(nextId)!;
      records.set(nextId, { ...next, status: 'READY', publicationSlot: 'CNPJ_ACTIVE' });
      if (previousId) {
        const prev = records.get(previousId)!;
        records.set(previousId, { ...prev, status: 'ARCHIVED', publicationSlot: null });
      }
    },
    async remove(id) {
      records.delete(id);
    },
  };
}

const active = (id: string, competencia: string, imported = 1000): SnapshotRecord => ({
  id,
  competencia,
  status: 'READY',
  publicationSlot: 'CNPJ_ACTIVE',
  recordsRead: imported,
  recordsImported: imported,
  recordsRejected: 0,
  recordsActive: 600,
  hash: `hash-${id}`,
});

const goodStats = {
  totalRows: 1100,
  activeRows: 700,
  rowsWithKnownCnae: 1080,
  rowsWithValidUf: 1095,
  duplicateCnpjRows: 0,
};

describe('snapshot CNPJ F2 — validações', () => {
  it('competência e UF', () => {
    expect(isValidCompetencia('2026-12')).toBe(true);
    expect(isValidCompetencia('2026-13')).toBe(false);
    expect(isValidCompetencia('12/2026')).toBe(false);
    expect(isValidUf('SP')).toBe(true);
    expect(isValidUf('XX')).toBe(false);
  });

  it('carga boa passa; vazia, duplicada e queda grande reprovam', () => {
    expect(validateSnapshot(goodStats, active('a', '2026-11')).ok).toBe(true);
    expect(validateSnapshot({ ...goodStats, totalRows: 0 }, null).ok).toBe(false);
    expect(validateSnapshot({ ...goodStats, duplicateCnpjRows: 3 }, null).ok).toBe(false);
    const drop = validateSnapshot({ ...goodStats, totalRows: 500 }, active('a', '2026-11', 1000));
    expect(drop.ok).toBe(false);
    expect(drop.failures.join(' ')).toContain('queda');
  });
});

describe('snapshot CNPJ F2 — rotina', () => {
  it('publica atomicamente e arquiva o anterior', async () => {
    const store = memoryStore([active('old', '2026-11')]);
    const result = await runSnapshotRoutine(store, {
      id: 'new',
      competencia: '2026-12',
      hash: 'hash-new',
      stats: goodStats,
    });
    expect(result.published).toBe(true);
    expect(result.alert).toBeNull();
    expect((await store.getActive())?.id).toBe('new');
    expect(store.records.get('old')?.status).toBe('ARCHIVED');
  });

  it('validação reprovada mantém o anterior servindo e alerta P1', async () => {
    const store = memoryStore([active('old', '2026-11')]);
    const result = await runSnapshotRoutine(store, {
      id: 'bad',
      competencia: '2026-12',
      hash: 'hash-bad',
      stats: { ...goodStats, totalRows: 10, activeRows: 1 },
    });
    expect(result.published).toBe(false);
    expect(result.alert?.severity).toBe('P1');
    expect((await store.getActive())?.id).toBe('old');
    expect(store.records.get('bad')?.status).toBe('FAILED');
  });

  it('competência repetida ou antiga não publica', async () => {
    const store = memoryStore([active('old', '2026-12')]);
    const result = await runSnapshotRoutine(store, {
      id: 'same',
      competencia: '2026-12',
      hash: 'hash-same',
      stats: goodStats,
    });
    expect(result.published).toBe(false);
    expect((await store.getActive())?.id).toBe('old');
  });

  it('retenção mantém ativo + arquivado recente e expurga o resto', async () => {
    const archived = (id: string, competencia: string): SnapshotRecord => ({
      ...active(id, competencia),
      status: 'ARCHIVED',
      publicationSlot: null,
    });
    const store = memoryStore([
      active('cur', '2026-11'),
      archived('prev', '2026-10'),
      archived('older', '2026-09'),
    ]);
    const result = await runSnapshotRoutine(store, {
      id: 'new',
      competencia: '2026-12',
      hash: 'hash-new',
      stats: goodStats,
    });
    expect(result.published).toBe(true);
    expect(result.purgedIds).toContain('older');
    expect(store.records.has('cur')).toBe(true); // arquivado recente = rollback
    expect(store.records.has('older')).toBe(false);
    // Atual (new) + anterior (cur) retidos; prev já expurgado na rotina.
    expect(store.records.has('prev')).toBe(false);
    expect(retentionPlan(await store.list())).toEqual([]);
  });

  it('rollback republica o arquivado mais recente', async () => {
    const store = memoryStore([active('old', '2026-11')]);
    await runSnapshotRoutine(store, {
      id: 'new',
      competencia: '2026-12',
      hash: 'hash-new',
      stats: goodStats,
    });
    const rolled = await rollbackSnapshot(store);
    expect(rolled?.id).toBe('old');
    expect((await store.getActive())?.id).toBe('old');
    expect(store.records.get('new')?.status).toBe('ARCHIVED');
  });
});
