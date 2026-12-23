import { createHash } from 'node:crypto';
import client from 'prom-client';
import { logger } from '../../../../lib/logger.js';

/**
 * Série Prometheus de drift detectado entre registros do Bitrix24 e o banco local (Agente 59 — Ruy).
 * Contador de DETECÇÕES: o mesmo drift persistente incrementa a cada scan (6h), então
 * `increase()` mede re-detecção, não drift novo nem estado atual — para estado, ver o gauge
 * `bitrix_sync_drift_current` abaixo.
 */
export const bitrixSyncDriftDetectedTotal =
  (client.register.getSingleMetric('bitrix_sync_drift_detected_total') as
    client.Counter<'tenant' | 'entity' | 'reason'> | undefined) ??
  new client.Counter({
    name: 'bitrix_sync_drift_detected_total',
    help: 'Total de divergências (drift) detectadas por checksum entre registros do Bitrix24 e o banco local.',
    labelNames: ['tenant', 'entity', 'reason'] as const,
  });

function driftGauge<Labels extends string>(
  name: string,
  help: string,
  labelNames: readonly Labels[],
): client.Gauge<Labels> {
  return (
    (client.register.getSingleMetric(name) as client.Gauge<Labels> | undefined) ??
    new client.Gauge({ name, help, labelNames: [...labelNames] })
  );
}

/**
 * Estado ATUAL do drift por razão, atualizado (set, inclusive 0) a cada scan concluído:
 * drift resolvido vira sinal 0, em vez de silêncio indistinguível de scan parado.
 * Ressalva: sem label de conexão — numa org com múltiplas conexões Bitrix, o último scan
 * de cada (tenant, entity) sobrescreve o anterior (mesma limitação multi-conexão do scan).
 */
export const bitrixSyncDriftCurrent = driftGauge(
  'bitrix_sync_drift_current',
  'Registros divergentes no último scan de drift concluído, por organização (tenant), entidade e razão.',
  ['tenant', 'entity', 'reason'] as const,
);

/** Frescor do scan: sem isto, worker desligado/Redis fora é indistinguível de "sem drift". */
export const bitrixSyncDriftScanLastSuccessTimestampSeconds = driftGauge(
  'bitrix_sync_drift_scan_last_success_timestamp_seconds',
  'Timestamp Unix (segundos) do último scan de drift concluído, por organização (tenant) e entidade.',
  ['tenant', 'entity'] as const,
);

/** 1 quando o último scan bateu no teto de páginas (recorte parcial), 0 quando esgotou o portal. */
export const bitrixSyncDriftScanIncomplete = driftGauge(
  'bitrix_sync_drift_scan_incomplete',
  'Se o último scan de drift foi parcial por teto de páginas (1) ou completo (0), por organização (tenant) e entidade.',
  ['tenant', 'entity'] as const,
);

/** Quantos registros únicos foram comparados no último scan (denominador do drift). */
export const bitrixSyncDriftRecordsChecked = driftGauge(
  'bitrix_sync_drift_records_checked',
  'Registros únicos comparados no último scan de drift, por organização (tenant) e entidade.',
  ['tenant', 'entity'] as const,
);

export interface CanonicalSyncRecord {
  /** ID do registro no Bitrix24 (`bitrixLeadId` ou `bitrixDealId`). */
  bitrixRecordId: string;
  /** ID local do Lead no banco (`Lead.id`), quando presente. */
  localId?: string | null;
  /** Etapa/status normalizado (`STATUS_ID` / `STAGE_ID` / `bitrixStageLabel`). */
  stage: string | null;
  /** Título ou nome principal do registro. */
  title?: string | null;
  /** Valor monetário normalizado (centavos ou número fixo). */
  value?: number | null;
  /** Campos de qualificação ou customFields relevantes para reconciliação. */
  fields?: Record<string, unknown> | null;
}

export type DriftReason =
  | 'checksum-mismatch'
  | 'missing-local'
  | 'missing-remote'
  | 'duplicate-id'
  | 'unknown-partial-scan';

/** Razões que são drift de verdade (unknown-partial-scan é ausência de prova, não divergência). */
const DRIFT_REASONS: readonly DriftReason[] = [
  'checksum-mismatch',
  'missing-local',
  'missing-remote',
  'duplicate-id',
];

export interface DriftItem {
  bitrixRecordId: string;
  localId: string | null;
  reason: DriftReason;
  remoteChecksum: string | null;
  localChecksum: string | null;
  diffFields: string[];
  /** Em duplicate-id: todos os localIds (ou ocorrências remotas) que colidem no mesmo bitrixRecordId. */
  /** IDs locais repetidos para o mesmo `bitrixRecordId` (só em `duplicate-id`). */
  duplicateLocalIds?: string[];
}

export interface DriftComparisonReport {
  organizationId: string;
  entityType: 'lead' | 'deal';
  checkedAt: string;
  /** Linhas brutas recebidas (inclui duplicidades). */
  totalRemote: number;
  totalLocal: number;
  /** IDs únicos de cada lado: inSync + itens por razão fecham contra estes totais. */
  uniqueRemoteCount: number;
  uniqueLocalCount: number;
  inSyncCount: number;
  /** Só razões de drift de verdade; unknown-partial-scan fica fora (ver unknownCount). */
  driftedCount: number;
  unknownCount: number;
  countsByReason: Record<DriftReason, number>;
  /** false quando o scan remoto bateu no teto de páginas: missing-remote vira unknown-partial-scan. */
  /** Itens de drift real; `unknown-partial-scan` não entra nesta conta. */
  /** Locais sem par remoto num scan parcial: estado desconhecido, não drift. */
  pagesExhausted: boolean;
  items: DriftItem[];
}

function stableNormalize(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
  if (Array.isArray(value)) return value.map(stableNormalize);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sortedKeys = Object.keys(obj).sort();
    const out: Record<string, unknown> = {};
    for (const k of sortedKeys) {
      out[k] = stableNormalize(obj[k]);
    }
    return out;
  }
  return value;
}

/**
 * Calcula o checksum SHA-256 determinístico dos campos canônicos de um registro para comparar
 * estado do Bitrix24 vs banco local sem depender da ordem das chaves JSON.
 */
export function computeRecordChecksum(record: CanonicalSyncRecord): string {
  const payload = stableNormalize({
    bitrixRecordId: String(record.bitrixRecordId).trim(),
    stage: record.stage ?? null,
    title: record.title ?? null,
    value: record.value ?? null,
    fields: record.fields ?? {},
  });
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

function computeDiffFields(remote: CanonicalSyncRecord, local: CanonicalSyncRecord): string[] {
  const diffs: string[] = [];
  if (stableNormalize(remote.stage) !== stableNormalize(local.stage)) diffs.push('stage');
  if (stableNormalize(remote.title) !== stableNormalize(local.title)) diffs.push('title');
  if (stableNormalize(remote.value) !== stableNormalize(local.value)) diffs.push('value');
  if (
    JSON.stringify(stableNormalize(remote.fields ?? {})) !==
    JSON.stringify(stableNormalize(local.fields ?? {}))
  ) {
    diffs.push('fields');
  }
  return diffs;
}

interface IndexedRecords {
  byId: Map<string, CanonicalSyncRecord>;
  /** IDs com mais de uma ocorrência no mesmo lado — duplicidade é drift, não colapsa em silêncio. */
  duplicateIds: Set<string>;
  localIdsById: Map<string, string[]>;
}

function indexRecords(records: CanonicalSyncRecord[]): IndexedRecords {
  const byId = new Map<string, CanonicalSyncRecord>();
  const duplicateIds = new Set<string>();
  const localIdsById = new Map<string, string[]>();
  for (const record of records) {
    const id = String(record.bitrixRecordId).trim();
    if (byId.has(id)) duplicateIds.add(id);
    byId.set(id, record);
    const localIds = localIdsById.get(id) ?? [];
    if (record.localId) localIds.push(record.localId);
    localIdsById.set(id, localIds);
  }
  return { byId, duplicateIds, localIdsById };
}

/**
 * Compara um lote de registros do Bitrix24 contra os registros correspondentes no banco local
 * via checksum SHA-256 determinístico, registrando telemetria e log estruturado de reconciliação
 * (Agente 59 — Ruy).
 *
 * `pagesExhausted=false` (scan remoto parcial por teto de páginas): registro local sem par
 * remoto NÃO é drift provado — o par pode estar além do teto — e é classificado
 * `unknown-partial-scan`, fora de `driftedCount` e do contador de detecções.
 * Duplicidade de `bitrixRecordId` em qualquer lado vira `duplicate-id` e sai da comparação
 * de checksum (não há par único para comparar).
 */
function indexByRecordId(records: CanonicalSyncRecord[]): {
  byId: Map<string, CanonicalSyncRecord>;
  duplicateIds: Set<string>;
} {
  const byId = new Map<string, CanonicalSyncRecord>();
  const duplicateIds = new Set<string>();
  for (const record of records) {
    const id = String(record.bitrixRecordId).trim();
    if (byId.has(id)) duplicateIds.add(id);
    else byId.set(id, record);
  }
  return { byId, duplicateIds };
}

export function detectBitrixLocalDrift(params: {
  organizationId: string;
  entityType: 'lead' | 'deal';
  remoteRecords: CanonicalSyncRecord[];
  localRecords: CanonicalSyncRecord[];
  /**
   * `false` quando a varredura remota bateu no teto de páginas: local sem par
   * remoto pode estar numa página não lida, então vira `unknown-partial-scan`
   * (fora de drift e do contador) em vez de falso `missing-remote`.
   */
  pagesExhausted?: boolean;
}): DriftComparisonReport {
  const { organizationId, entityType, remoteRecords, localRecords } = params;
  const pagesExhausted = params.pagesExhausted ?? true;
  const remote = indexRecords(remoteRecords);
  const local = indexRecords(localRecords);
  const duplicateIds = new Set([...remote.duplicateIds, ...local.duplicateIds]);
  const remoteIndex = indexByRecordId(remoteRecords);
  const localIndex = indexByRecordId(localRecords);
  const remoteById = remoteIndex.byId;
  const localById = localIndex.byId;
  const duplicateIds = new Set([...remoteIndex.duplicateIds, ...localIndex.duplicateIds]);

  const items: DriftItem[] = [];
  let inSyncCount = 0;

  const pushItem = (item: DriftItem) => {
    items.push(item);
    if (item.reason !== 'unknown-partial-scan') {
      bitrixSyncDriftDetectedTotal.inc({
        tenant: organizationId,
        entity: entityType,
        reason: item.reason,
      });
    }
  };

  for (const bitrixRecordId of duplicateIds) {
    const duplicateLocalIds = local.localIdsById.get(bitrixRecordId) ?? [];
    pushItem({
      bitrixRecordId,
      localId: duplicateLocalIds[0] ?? local.byId.get(bitrixRecordId)?.localId ?? null,
      reason: 'duplicate-id',
      remoteChecksum: remote.byId.has(bitrixRecordId)
        ? computeRecordChecksum(remote.byId.get(bitrixRecordId) as CanonicalSyncRecord)
        : null,
      localChecksum: local.byId.has(bitrixRecordId)
        ? computeRecordChecksum(local.byId.get(bitrixRecordId) as CanonicalSyncRecord)
        : null,
      diffFields: ['all'],
      duplicateLocalIds,
    });
  }

  for (const [bitrixRecordId, remoteRecord] of remote.byId) {
    if (duplicateIds.has(bitrixRecordId)) continue;
    const remoteChecksum = computeRecordChecksum(remoteRecord);
    const localRecord = local.byId.get(bitrixRecordId);
    if (!localRecord) {
      pushItem({
    const remote = remoteById.get(bitrixRecordId);
    const local = localById.get(bitrixRecordId);
    items.push({
      localId: local?.localId ?? null,
      remoteChecksum: remote ? computeRecordChecksum(remote) : null,
      localChecksum: local ? computeRecordChecksum(local) : null,
      diffFields: ['bitrixRecordId'],
      duplicateLocalIds: localRecords
        .filter((l) => String(l.bitrixRecordId).trim() === bitrixRecordId)
        .map((l) => l.localId)
        .filter((id): id is string => Boolean(id)),
    bitrixSyncDriftDetectedTotal.inc({
      tenant: organizationId,
      entity: entityType,
  for (const [bitrixRecordId, remote] of remoteById) {
    const remoteChecksum = computeRecordChecksum(remote);
    const local = localById.get(bitrixRecordId);
    if (!local) {
      items.push({
        bitrixRecordId,
        localId: null,
        reason: 'missing-local',
        remoteChecksum,
        localChecksum: null,
        diffFields: ['all'],
      });
      continue;
    }

    const localChecksum = computeRecordChecksum(localRecord);
    if (remoteChecksum !== localChecksum) {
      pushItem({
        bitrixRecordId,
        localId: localRecord.localId ?? null,
        reason: 'checksum-mismatch',
        remoteChecksum,
        localChecksum,
        diffFields: computeDiffFields(remoteRecord, localRecord),
      });
    } else {
      inSyncCount++;
    }
  }

  for (const [bitrixRecordId, localRecord] of local.byId) {
    if (remote.byId.has(bitrixRecordId) || duplicateIds.has(bitrixRecordId)) continue;
    pushItem({
      bitrixRecordId,
      localId: localRecord.localId ?? null,
      reason: pagesExhausted ? 'missing-remote' : 'unknown-partial-scan',
      remoteChecksum: null,
      localChecksum: computeRecordChecksum(localRecord),
      diffFields: ['all'],
    });
  }

  const countsByReason: Record<DriftReason, number> = {
    'checksum-mismatch': 0,
    'missing-local': 0,
    'missing-remote': 0,
    'duplicate-id': 0,
    'unknown-partial-scan': 0,
  };
  for (const item of items) countsByReason[item.reason]++;
  const driftedCount = DRIFT_REASONS.reduce((sum, reason) => sum + countsByReason[reason], 0);
  const unknownCount = countsByReason['unknown-partial-scan'];

  for (const reason of DRIFT_REASONS) {
    bitrixSyncDriftCurrent.set(
      { tenant: organizationId, entity: entityType, reason },
      countsByReason[reason],
    );
  }
  bitrixSyncDriftScanLastSuccessTimestampSeconds.set(
    { tenant: organizationId, entity: entityType },
    Math.floor(Date.now() / 1000),
  );
  bitrixSyncDriftScanIncomplete.set(
    { tenant: organizationId, entity: entityType },
    pagesExhausted ? 0 : 1,
  );
  bitrixSyncDriftRecordsChecked.set(
    { tenant: organizationId, entity: entityType },
    new Set([...remote.byId.keys(), ...local.byId.keys()]).size,
  );
  for (const [bitrixRecordId, local] of localById) {
    if (duplicateIds.has(bitrixRecordId)) continue;
    if (!remoteById.has(bitrixRecordId)) {
      const localChecksum = computeRecordChecksum(local);
      if (!pagesExhausted) {
        items.push({
          bitrixRecordId,
          localId: local.localId ?? null,
          reason: 'unknown-partial-scan',
          remoteChecksum: null,
          localChecksum,
          diffFields: [],
        });
        continue;
      }
      items.push({
        bitrixRecordId,
        localId: local.localId ?? null,
        reason: 'missing-remote',
        remoteChecksum: null,
        localChecksum,
        diffFields: ['all'],
      });
      bitrixSyncDriftDetectedTotal.inc({
        tenant: organizationId,
        entity: entityType,
        reason: 'missing-remote',
      });
    }
  const unknownCount = items.filter((i) => i.reason === 'unknown-partial-scan').length;
  const driftedCount = items.length - unknownCount;

  if (driftedCount > 0) {
    logger.warn(
      {
        organizationId,
        entityType,
        driftedCount,
        unknownCount,
        pagesExhausted,
        inSyncCount,
        pagesExhausted,
      },
      '[bitrix] Drift detectado entre registros do Bitrix24 e banco local',
    );
  }

  return {
    organizationId,
    entityType,
    checkedAt: new Date().toISOString(),
    totalRemote: remoteRecords.length,
    totalLocal: localRecords.length,
    uniqueRemoteCount: remote.byId.size,
    uniqueLocalCount: local.byId.size,
    // Totais sobre os mapas deduplicados: usar o comprimento bruto contava registros
    // repetidos (páginas deslocadas) e fazia drifted+inSync não fechar com o total.
    totalRemote: remoteById.size,
    totalLocal: localById.size,
    inSyncCount,
    driftedCount,
    unknownCount,
    countsByReason,
    pagesExhausted,
    items,
  };
}
