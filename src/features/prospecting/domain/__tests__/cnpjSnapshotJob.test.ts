import { describe, expect, it } from 'vitest';
import type { SnapshotAlert, SnapshotRecord, SnapshotStore } from '../cnpjSnapshot';
import { runCnpjSnapshotJob, type SnapshotStagingBatch } from '../cnpjSnapshotJob';

function memoryStore(initial: SnapshotRecord[] = []): SnapshotStore {
  const records = new Map(initial.map((r) => [r.id, { ...r }]));
  return {
    async getActive() {
      return [...records.values()].find((r) => r.publicationSlot) ?? null;
    },
    async list() {
      return [...records.values()];
    },
    async save(record) {
      records.set(record.id, { ...record });
    },
    async publishAtomically(nextId, previousId) {
      const next = records.get(nextId)!;
      next.status = 'READY';
      next.publicationSlot = 'CNPJ_ACTIVE';
      if (previousId) {
        const previous = records.get(previousId)!;
        previous.status = 'ARCHIVED';
        previous.publicationSlot = null;
      }
    },
    async remove(id) {
      records.delete(id);
    },
  };
}

const activeJune: SnapshotRecord = {
  id: 'snapshot-2026-06',
  competencia: '2026-06',
  status: 'READY',
  publicationSlot: 'CNPJ_ACTIVE',
  recordsRead: 1000,
  recordsImported: 1000,
  recordsRejected: 0,
  recordsActive: 900,
  hash: 'hash-junho',
};

const goodBatch: SnapshotStagingBatch = {
  competencia: '2026-07',
  hash: 'hash-julho',
  stats: {
    totalRows: 1000,
    activeRows: 900,
    rowsWithKnownCnae: 990,
    rowsWithValidUf: 999,
    duplicateCnpjRows: 0,
  },
};

describe('job do snapshot CNPJ — fiação sintética', () => {
  it('publica competência nova e não alerta', async () => {
    const alerts: SnapshotAlert[] = [];
    const report = await runCnpjSnapshotJob({
      store: memoryStore([activeJune]),
      loadStaging: async () => goodBatch,
      alertSink: async (a) => void alerts.push(a),
    });
    expect(report.outcome).toBe('published');
    expect(report.activeCompetencia).toBe('2026-07');
    expect(alerts).toEqual([]);
  });

  it('reexecutar competência já publicada é no-op', async () => {
    const report = await runCnpjSnapshotJob({
      store: memoryStore([{ ...activeJune, competencia: '2026-07' }]),
      loadStaging: async () => goodBatch,
      alertSink: async () => undefined,
    });
    expect(report.outcome).toBe('skipped');
    expect(report.activeCompetencia).toBe('2026-07');
  });

  it('falha da fonte alerta P1 e mantém o anterior servindo', async () => {
    const alerts: SnapshotAlert[] = [];
    const report = await runCnpjSnapshotJob({
      store: memoryStore([activeJune]),
      loadStaging: async () => {
        throw new Error('arquivo sintético ausente');
      },
      alertSink: async (a) => void alerts.push(a),
    });
    expect(report.outcome).toBe('source_failed');
    expect(report.activeCompetencia).toBe('2026-06');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('P1');
  });

  it('lote reprovado na validação alerta e não publica', async () => {
    const alerts: SnapshotAlert[] = [];
    const report = await runCnpjSnapshotJob({
      store: memoryStore([activeJune]),
      loadStaging: async () => ({
        ...goodBatch,
        stats: { ...goodBatch.stats, totalRows: 10, activeRows: 1 },
      }),
      alertSink: async (a) => void alerts.push(a),
    });
    expect(report.outcome).toBe('rejected');
    expect(report.activeCompetencia).toBe('2026-06');
    expect(alerts).toHaveLength(1);
  });
});
