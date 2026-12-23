/**
 * Adaptador Prisma do SnapshotStore (Amon 43, handoff MSG-20261213-0584
 * liberado 22:01; coleta real A1–A5 segue NÃO autorizada).
 *
 * Persiste o registro do snapshot CNPJ em `MarketIntelligenceDataset`
 * (model existente, sem migration nova): `dataset='CNPJ_COMPANIES'`,
 * slot único `CNPJ_ACTIVE` (unique no banco), status espelhando o domínio
 * puro de `cnpjSnapshot.ts`. As empresas do snapshot vivem em
 * `MarketIntelligenceCompany` (FK datasetId, cascade no expurgo) — a
 * carga das linhas é do importador, fora desta fatia; aqui só o registro
 * e a troca atômica de slot.
 *
 * Cliente injetável por interface estrutural mínima: testes usam fake
 * sintético sem banco; sem cliente injetado, usa o `prisma` compartilhado
 * via import dinâmico (não instancia nada no import deste módulo).
 *
 * RLS: escrita exige contexto do importador (`app.bypass_rls=on`, policy
 * `market_intelligence_write`) — quem fia o job real injeta o cliente com
 * esse contexto; sem ele, o banco recusa a escrita (fail-closed). A
 * allowlist de bypass em produção é dos donos de `src/lib/prisma*`, fora
 * desta fatia.
 */
import type { SnapshotRecord, SnapshotStatus, SnapshotStore } from '../domain/cnpjSnapshot.js';

export const CNPJ_DATASET = 'CNPJ_COMPANIES';
export const CNPJ_SLOT = 'CNPJ_ACTIVE';

interface DatasetRow {
  id: string;
  competencia: string;
  status: SnapshotStatus;
  publicationSlot: string | null;
  recordsRead: bigint;
  recordsImported: bigint;
  recordsRejected: bigint;
  recordsActive: bigint;
  hash: string;
  error: string | null;
}

interface DatasetDelegate {
  findFirst(args: unknown): Promise<DatasetRow | null>;
  findMany(args: unknown): Promise<DatasetRow[]>;
  upsert(args: unknown): Promise<DatasetRow>;
  update(args: unknown): Promise<DatasetRow>;
  delete(args: unknown): Promise<DatasetRow>;
}

/** Superfície mínima do PrismaClient usada aqui (fake nos testes). */
export interface SnapshotPrismaClient {
  marketIntelligenceDataset: DatasetDelegate;
  $transaction<T>(fn: (tx: SnapshotPrismaClient) => Promise<T>): Promise<T>;
}

export interface PrismaSnapshotStoreOptions {
  /** Origem gravada no registro (sem URL de coleta nesta fatia). */
  source?: string;
  pipelineVersion?: string;
}

const SELECT = {
  id: true,
  competencia: true,
  status: true,
  publicationSlot: true,
  recordsRead: true,
  recordsImported: true,
  recordsRejected: true,
  recordsActive: true,
  hash: true,
  error: true,
} as const;

function toRecord(row: DatasetRow): SnapshotRecord {
  return {
    id: row.id,
    competencia: row.competencia,
    status: row.status,
    publicationSlot: row.publicationSlot,
    recordsRead: Number(row.recordsRead),
    recordsImported: Number(row.recordsImported),
    recordsRejected: Number(row.recordsRejected),
    recordsActive: Number(row.recordsActive),
    hash: row.hash,
    ...(row.error ? { error: row.error } : {}),
  };
}

export class PrismaSnapshotStore implements SnapshotStore {
  private clientPromise: Promise<SnapshotPrismaClient> | null = null;

  constructor(
    private readonly injected?: SnapshotPrismaClient,
    private readonly options: PrismaSnapshotStoreOptions = {},
  ) {}

  private client(): Promise<SnapshotPrismaClient> {
    if (this.injected) return Promise.resolve(this.injected);
    this.clientPromise ??= import('../../../lib/prisma.js').then(
      (mod) => mod.prisma as unknown as SnapshotPrismaClient,
    );
    return this.clientPromise;
  }

  async getActive(): Promise<SnapshotRecord | null> {
    const prisma = await this.client();
    const row = await prisma.marketIntelligenceDataset.findFirst({
      where: { dataset: CNPJ_DATASET, publicationSlot: CNPJ_SLOT, status: 'READY' },
      select: SELECT,
    });
    return row ? toRecord(row) : null;
  }

  async list(): Promise<SnapshotRecord[]> {
    const prisma = await this.client();
    const rows = await prisma.marketIntelligenceDataset.findMany({
      where: { dataset: CNPJ_DATASET },
      orderBy: { competencia: 'asc' },
      select: SELECT,
    });
    return rows.map(toRecord);
  }

  async save(record: SnapshotRecord): Promise<void> {
    const prisma = await this.client();
    const data = {
      dataset: CNPJ_DATASET,
      competencia: record.competencia,
      source: this.options.source ?? 'Receita Federal do Brasil (Dados Abertos CNPJ)',
      status: record.status,
      // Save nunca ocupa o slot: só publishAtomically troca o ativo.
      publicationSlot: null,
      recordsRead: BigInt(record.recordsRead),
      recordsImported: BigInt(record.recordsImported),
      recordsRejected: BigInt(record.recordsRejected),
      recordsActive: BigInt(record.recordsActive),
      hash: record.hash,
      pipelineVersion: this.options.pipelineVersion ?? 'snapshot-store-v1',
      error: record.error ?? null,
      finishedAt: record.status === 'FAILED' ? new Date() : null,
    };
    await prisma.marketIntelligenceDataset.upsert({
      where: { id: record.id },
      create: { id: record.id, startedAt: new Date(), ...data },
      update: data,
      select: SELECT,
    });
  }

  async publishAtomically(nextId: string, previousId: string | null): Promise<void> {
    const prisma = await this.client();
    // biome-ignore lint/plugin/no-prisma-tx-escape: catálogo global sem tenant; runInTransaction exige tenant e a escrita é do importador (app.bypass_rls=on, policy market_intelligence_write) sobre o cliente injetado — todas as operações usam o tx recebido.
    await prisma.$transaction(async (tx) => {
      // Libera o slot antes de ocupá-lo: unique em publicationSlot.
      if (previousId && previousId !== nextId) {
        await tx.marketIntelligenceDataset.update({
          where: { id: previousId },
          data: { status: 'ARCHIVED', publicationSlot: null },
          select: SELECT,
        });
      }
      await tx.marketIntelligenceDataset.update({
        where: { id: nextId },
        data: { status: 'READY', publicationSlot: CNPJ_SLOT, activatedAt: new Date(), error: null },
        select: SELECT,
      });
    });
  }

  async remove(id: string): Promise<void> {
    const prisma = await this.client();
    // Cascade apaga as MarketIntelligenceCompany do dataset expurgado.
    await prisma.marketIntelligenceDataset.delete({ where: { id }, select: SELECT });
  }
}
