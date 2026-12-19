import { describe, expect, it } from 'vitest';
import { runSnapshotDryRun, type DryRunAlert } from '../../domain/cnpjSnapshotDryRun';
import { PrismaSnapshotStore, type SnapshotPrismaClient } from '../PrismaSnapshotStore';

/**
 * Fake sintético do delegate MarketIntelligenceDataset: mesmas regras que
 * importam aqui (unique de publicationSlot, transação com rollback em
 * erro, BigInt nos contadores). Nenhum banco, rede ou dado real.
 */
type Row = Record<string, unknown> & { id: string };

function fakePrisma(seed: Row[] = []): SnapshotPrismaClient & { rows: Map<string, Row> } {
  const rows = new Map(seed.map((r) => [r.id, { ...r }]));
  const delegate = {
    async findFirst(args: { where: Record<string, unknown> }) {
      return (
        [...rows.values()].find((r) =>
          Object.entries(args.where).every(([k, v]) => r[k] === v),
        ) ?? null
      );
    },
    async findMany(args: { where: Record<string, unknown> }) {
      return [...rows.values()]
        .filter((r) => Object.entries(args.where).every(([k, v]) => r[k] === v))
        .sort((a, b) => String(a.competencia).localeCompare(String(b.competencia)));
    },
    async upsert(args: { where: { id: string }; create: Row; update: Row }) {
      const existing = rows.get(args.where.id);
      const row = existing ? { ...existing, ...args.update } : { ...args.create };
      rows.set(row.id, row);
      return row;
    },
    async update(args: { where: { id: string }; data: Row }) {
      const existing = rows.get(args.where.id);
      if (!existing) throw new Error(`registro ausente: ${args.where.id}`);
      if (args.data.publicationSlot) {
        const clash = [...rows.values()].find(
          (r) => r.id !== existing.id && r.publicationSlot === args.data.publicationSlot,
        );
        if (clash) throw new Error('unique publicationSlot violado');
      }
      const row = { ...existing, ...args.data };
      rows.set(row.id, row);
      return row;
    },
    async delete(args: { where: { id: string } }) {
      const existing = rows.get(args.where.id);
      if (!existing) throw new Error(`registro ausente: ${args.where.id}`);
      rows.delete(args.where.id);
      return existing;
    },
  };
  const client = {
    rows,
    marketIntelligenceDataset: delegate,
    async $transaction<T>(fn: (tx: SnapshotPrismaClient) => Promise<T>): Promise<T> {
      const backup = new Map([...rows.entries()].map(([k, v]) => [k, { ...v }]));
      try {
        return await fn(client);
      } catch (err) {
        rows.clear();
        for (const [k, v] of backup) rows.set(k, v);
        throw err;
      }
    },
  };
  return client as SnapshotPrismaClient & { rows: Map<string, Row> };
}

function datasetRow(competencia: string, overrides: Row = {}): Row {
  return {
    id: `snapshot-${competencia}`,
    dataset: 'CNPJ_COMPANIES',
    competencia,
    source: 'sintetico',
    status: 'ARCHIVED',
    publicationSlot: null,
    recordsRead: 1000n,
    recordsImported: 1000n,
    recordsRejected: 0n,
    recordsActive: 900n,
    hash: `hash-${competencia}`,
    pipelineVersion: 'teste',
    error: null,
    ...overrides,
  };
}

const goodStats = {
  totalRows: 1000,
  activeRows: 900,
  rowsWithKnownCnae: 990,
  rowsWithValidUf: 999,
  duplicateCnpjRows: 0,
};

describe('PrismaSnapshotStore + dry-run sintético (item 10)', () => {
  it('dry-run completo: publish, keep_previous_alert P2, rollback, retenção e P3', async () => {
    const prisma = fakePrisma([
      datasetRow('2026-05'),
      datasetRow('2026-06', { status: 'READY', publicationSlot: 'CNPJ_ACTIVE' }),
    ]);
    const store = new PrismaSnapshotStore(prisma);
    const sent: DryRunAlert[] = [];

    const report = await runSnapshotDryRun(store, {
      goodBatch: { competencia: '2026-07', hash: 'hash-2026-07', stats: goodStats },
      badBatch: {
        competencia: '2026-08',
        hash: 'hash-2026-08',
        stats: { ...goodStats, totalRows: 10, activeRows: 1 },
      },
      currentCompetencia: '2026-10',
      alertSink: async (a) => void sent.push(a),
    });

    expect(report.steps.map((s) => [s.step, s.outcome])).toEqual([
      ['publish', 'published'],
      ['keep_previous_alert', 'rejected'],
      ['rollback', 'republicado 2026-06'],
      ['retention', 'retidas 2026-06, 2026-07'],
      ['staleness', 'alerta P3 simulado'],
    ]);
    // 2026-05 expurgado pela retenção na publicação de 2026-07.
    expect([...prisma.rows.keys()].sort()).toEqual([
      'snapshot-2026-06',
      'snapshot-2026-07',
      'snapshot-2026-08',
    ]);
    expect(report.finalActiveCompetencia).toBe('2026-06');
    expect(report.retainedCompetencias).toEqual(['2026-06', '2026-07']);
    // Alertas só ao destinatário simulado: P2 do lote reprovado + P3 staleness.
    expect(sent.map((a) => a.severity)).toEqual(['P2', 'P3']);
    expect(sent.every((a) => a.recipient === 'simulado')).toBe(true);
    // Lote reprovado gravado FAILED com motivo, sem ocupar slot.
    const failed = prisma.rows.get('snapshot-2026-08');
    expect(failed?.status).toBe('FAILED');
    expect(failed?.publicationSlot).toBeNull();
    expect(String(failed?.error)).toContain('validação reprovada');
  });

  it('save nunca ocupa o slot e publishAtomically troca numa transação', async () => {
    const prisma = fakePrisma([
      datasetRow('2026-06', { status: 'READY', publicationSlot: 'CNPJ_ACTIVE' }),
    ]);
    const store = new PrismaSnapshotStore(prisma);
    await store.save({
      id: 'snapshot-2026-07',
      competencia: '2026-07',
      status: 'VALIDATING',
      publicationSlot: 'CNPJ_ACTIVE',
      recordsRead: 1000,
      recordsImported: 0,
      recordsRejected: 0,
      recordsActive: 900,
      hash: 'hash-2026-07',
    });
    expect(prisma.rows.get('snapshot-2026-07')?.publicationSlot).toBeNull();
    expect((await store.getActive())?.competencia).toBe('2026-06');

    await store.publishAtomically('snapshot-2026-07', 'snapshot-2026-06');
    expect((await store.getActive())?.competencia).toBe('2026-07');
    expect(prisma.rows.get('snapshot-2026-06')?.status).toBe('ARCHIVED');
    expect(prisma.rows.get('snapshot-2026-07')?.recordsRead).toBe(1000n);
  });

  it('falha dentro da transação não deixa slot vazio nem duplicado', async () => {
    const prisma = fakePrisma([
      datasetRow('2026-06', { status: 'READY', publicationSlot: 'CNPJ_ACTIVE' }),
    ]);
    const store = new PrismaSnapshotStore(prisma);
    await expect(
      store.publishAtomically('snapshot-inexistente', 'snapshot-2026-06'),
    ).rejects.toThrow('registro ausente');
    const active = await store.getActive();
    expect(active?.competencia).toBe('2026-06');
    expect(active?.status).toBe('READY');
  });

  it('sem snapshot anterior, lote reprovado alerta P1 e nada serve', async () => {
    const store = new PrismaSnapshotStore(fakePrisma());
    const sent: DryRunAlert[] = [];
    const report = await runSnapshotDryRun(store, {
      goodBatch: {
        competencia: '2026-07',
        hash: 'hash-ruim',
        stats: { ...goodStats, totalRows: 0, activeRows: 0 },
      },
      badBatch: { competencia: '2026-08', hash: 'hash-ruim-2', stats: goodStats },
      currentCompetencia: '2026-08',
      alertSink: async (a) => void sent.push(a),
    });
    expect(report.steps[0].outcome).toBe('rejected');
    expect(sent[0].severity).toBe('P1');
  });
});
