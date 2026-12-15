/**
 * Rotina do snapshot CNPJ (prospecção R$ 0, fatia F2 — Agente 43 Amon,
 * desenho do Ravi 40 em preparacao/40-prospeccao-snapshot-cnae-desenho.md).
 *
 * Lógica pura com store injetado: carga em staging, validações, publicação
 * atômica do slot CNPJ_ACTIVE, rollback e retenção. O adaptador Prisma
 * (MarketIntelligenceDataset/Company) é fatia seguinte com os donos de
 * dados; aqui nenhum banco é tocado e nenhuma fonte externa é buscada —
 * a carga chega pronta do importador (arquivo sintético nos testes).
 *
 * Invariantes:
 * - o slot ativo nunca é sobrescrito durante a carga;
 * - validação reprovada mantém o snapshot anterior servindo (nunca zero
 *   silencioso) e gera alerta;
 * - publicação troca o slot numa única operação do store (atômica);
 * - retenção mantém competência atual + anterior, expurga as demais.
 */

export type SnapshotStatus = 'PENDING' | 'PROCESSING' | 'VALIDATING' | 'READY' | 'FAILED' | 'ARCHIVED';

export interface SnapshotRecord {
  id: string;
  competencia: string; // YYYY-MM
  status: SnapshotStatus;
  publicationSlot: string | null;
  recordsRead: number;
  recordsImported: number;
  recordsRejected: number;
  recordsActive: number;
  hash: string;
  error?: string;
}

export interface SnapshotRowStats {
  totalRows: number;
  activeRows: number;
  rowsWithKnownCnae: number;
  rowsWithValidUf: number;
  duplicateCnpjRows: number;
}

export interface SnapshotStore {
  /** Snapshot atualmente publicado no slot, ou null. */
  getActive(): Promise<SnapshotRecord | null>;
  /** Todos os snapshots conhecidos (para retenção/rollback). */
  list(): Promise<SnapshotRecord[]>;
  /** Persiste/atualiza um registro de staging (sem tocar o slot). */
  save(record: SnapshotRecord): Promise<void>;
  /**
   * Publicação atômica: novo vira READY+slot, anterior vira ARCHIVED sem
   * slot, numa única transação do adaptador.
   */
  publishAtomically(nextId: string, previousId: string | null): Promise<void>;
  /** Remove snapshot expurgado pela retenção. */
  remove(id: string): Promise<void>;
}

export interface SnapshotAlert {
  severity: 'P1' | 'P2';
  competencia: string;
  reason: string;
}

export interface ValidationResult {
  ok: boolean;
  failures: string[];
}

const UF_VALIDAS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);

export function isValidUf(uf: string | null | undefined): boolean {
  return !!uf && UF_VALIDAS.has(uf.trim().toUpperCase());
}

export function isValidCompetencia(competencia: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export interface ValidationThresholds {
  /** Fração mínima de linhas ATIVA (cadastro público tem muitas baixadas). */
  minActiveRatio: number;
  minKnownCnaeRatio: number;
  minValidUfRatio: number;
  /** Queda máxima de linhas importadas vs. snapshot anterior. */
  maxDropRatioVsPrevious: number;
}

export const DEFAULT_THRESHOLDS: ValidationThresholds = {
  minActiveRatio: 0.3,
  minKnownCnaeRatio: 0.9,
  minValidUfRatio: 0.95,
  maxDropRatioVsPrevious: 0.2,
};

export function validateSnapshot(
  stats: SnapshotRowStats,
  previous: SnapshotRecord | null,
  thresholds: ValidationThresholds = DEFAULT_THRESHOLDS,
): ValidationResult {
  const failures: string[] = [];
  if (stats.totalRows <= 0) failures.push('carga vazia');
  if (stats.duplicateCnpjRows > 0) {
    failures.push(`${stats.duplicateCnpjRows} CNPJ duplicados na carga`);
  }
  if (stats.totalRows > 0) {
    if (stats.activeRows / stats.totalRows < thresholds.minActiveRatio) {
      failures.push('proporção de empresas ATIVA abaixo do mínimo');
    }
    if (stats.rowsWithKnownCnae / stats.totalRows < thresholds.minKnownCnaeRatio) {
      failures.push('proporção de CNAE conhecido abaixo do mínimo');
    }
    if (stats.rowsWithValidUf / stats.totalRows < thresholds.minValidUfRatio) {
      failures.push('proporção de UF válida abaixo do mínimo');
    }
  }
  if (previous && previous.recordsImported > 0) {
    const drop = 1 - stats.totalRows / previous.recordsImported;
    if (drop > thresholds.maxDropRatioVsPrevious) {
      failures.push('queda de linhas vs. snapshot anterior acima do tolerado');
    }
  }
  return { ok: failures.length === 0, failures };
}

/** IDs a expurgar: mantém o ativo e o arquivado mais recente (rollback). */
export function retentionPlan(records: SnapshotRecord[]): string[] {
  const active = records.find((r) => r.publicationSlot === 'CNPJ_ACTIVE');
  const archived = records
    .filter((r) => r.status === 'ARCHIVED')
    .sort((a, b) => b.competencia.localeCompare(a.competencia));
  const keep = new Set([active?.id, archived[0]?.id].filter(Boolean));
  return records
    .filter((r) => (r.status === 'ARCHIVED' || r.status === 'FAILED') && !keep.has(r.id))
    .map((r) => r.id);
}

export interface SnapshotRunInput {
  id: string;
  competencia: string;
  hash: string;
  stats: SnapshotRowStats;
  thresholds?: ValidationThresholds;
}

export interface SnapshotRunResult {
  published: boolean;
  record: SnapshotRecord;
  previousId: string | null;
  purgedIds: string[];
  alert: SnapshotAlert | null;
}

export async function runSnapshotRoutine(
  store: SnapshotStore,
  input: SnapshotRunInput,
): Promise<SnapshotRunResult> {
  const previous = await store.getActive();
  const record: SnapshotRecord = {
    id: input.id,
    competencia: input.competencia,
    status: 'PROCESSING',
    publicationSlot: null,
    recordsRead: input.stats.totalRows,
    recordsImported: 0,
    recordsRejected: 0,
    recordsActive: input.stats.activeRows,
    hash: input.hash,
  };

  const fail = async (reason: string): Promise<SnapshotRunResult> => {
    record.status = 'FAILED';
    record.error = reason;
    await store.save(record);
    return {
      published: false,
      record,
      previousId: previous?.id ?? null,
      purgedIds: [],
      alert: { severity: 'P1', competencia: input.competencia, reason },
    };
  };

  if (!isValidCompetencia(input.competencia)) {
    return fail(`competência inválida: ${input.competencia}`);
  }
  if (previous && input.competencia <= previous.competencia) {
    return fail('competência não é mais nova que a do snapshot ativo');
  }

  await store.save(record);
  record.status = 'VALIDATING';
  await store.save(record);

  const validation = validateSnapshot(input.stats, previous, input.thresholds);
  if (!validation.ok) {
    return fail(`validação reprovada: ${validation.failures.join('; ')}`);
  }

  record.recordsImported = input.stats.totalRows;
  record.recordsRejected = 0;
  await store.save(record);
  await store.publishAtomically(record.id, previous?.id ?? null);
  record.status = 'READY';
  record.publicationSlot = 'CNPJ_ACTIVE';

  const purgedIds = retentionPlan(await store.list());
  for (const id of purgedIds) await store.remove(id);

  return { published: true, record, previousId: previous?.id ?? null, purgedIds, alert: null };
}

/** Rollback: republica o arquivado mais recente e arquiva o atual. */
export async function rollbackSnapshot(store: SnapshotStore): Promise<SnapshotRecord | null> {
  const records = await store.list();
  const active = records.find((r) => r.publicationSlot === 'CNPJ_ACTIVE') ?? null;
  const target = records
    .filter((r) => r.status === 'ARCHIVED')
    .sort((a, b) => b.competencia.localeCompare(a.competencia))[0];
  if (!target) return null;
  await store.publishAtomically(target.id, active?.id ?? null);
  return { ...target, status: 'READY', publicationSlot: 'CNPJ_ACTIVE' };
}
