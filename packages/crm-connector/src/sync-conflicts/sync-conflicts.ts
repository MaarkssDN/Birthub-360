// N12 — Resolução de conflitos de sync (53 Vega, Squad 50).
//
// Regra clara quando Birthub e CRM editam o mesmo registro: merge de três
// vias POR CAMPO, comparando cada lado com a última base comum conhecida
// (o estado na última sincronização bem-sucedida dos dois lados).
//
//   base == local == remote ......... sem mudança
//   só um lado mudou o campo ........ vale o lado que mudou (auto-merge,
//                                      inclusive quando os dois lados editaram
//                                      campos DIFERENTES do mesmo registro)
//   os dois mudaram p/ o mesmo valor  sem conflito (convergência)
//   os dois mudaram p/ valores ≠ ..... CONFLITO naquele campo
//
// Conflito nunca é resolvido em silêncio por padrão: a política padrão é
// 'manual' (quarentena + decisão humana registrada, frente 07 §5.5). O
// tenant pode configurar outra estratégia por entidade/campo, mas campos
// protegidos, exclusão × edição e ausência de base comum SEMPRE vão para
// decisão humana — nenhuma configuração sobrescreve isso.
//
// Este módulo é puro (sem rede, sem banco, sem relógio próprio): quem chama
// persiste o resultado e a trilha de auditoria. A trilha guarda hashes e
// nomes de campo, nunca valores (PII fica fora do log — frente 07 §4).

import { createHash } from 'node:crypto';

/** Valor de um campo sincronizado já mapeado (frente 02): JSON-serializável. */
export type SyncFieldValue = string | number | boolean | null | SyncFieldValue[] | { [key: string]: SyncFieldValue };

export interface SyncRecordSnapshot {
  tenantId: string;
  connectionId: string;
  entityKind: string;
  externalId: string;
  /** Campos semânticos (já traduzidos pelo mapeamento), nunca códigos nativos. */
  fields: Record<string, SyncFieldValue>;
  /** ISO 8601 da última edição NESTE lado; só usado por 'last-write-wins'. */
  updatedAt?: string;
  /** Exclusão (tombstone) neste lado. Exclusão × edição é sempre manual. */
  deleted?: boolean;
}

export type ConflictStrategy = 'manual' | 'crm-wins' | 'birthub-wins' | 'last-write-wins';

export interface ConflictPolicy {
  /** Estratégia geral do tenant/conexão. Padrão seguro: 'manual'. */
  strategy?: ConflictStrategy;
  /** Sobrescreve a estratégia por campo semântico (ex.: { telefone: 'crm-wins' }). */
  fieldStrategies?: Record<string, ConflictStrategy>;
  /**
   * Campos que NUNCA resolvem automaticamente, qualquer que seja a estratégia
   * (ex.: etapa do funil, valor, responsável). Decisão humana sempre.
   */
  protectedFields?: string[];
  /**
   * Janela de tolerância de relógio (ms) para 'last-write-wins': edições
   * dentro dela são consideradas simultâneas e vão para decisão manual,
   * porque relógio de CRM × Birthub não é confiável nessa precisão.
   * Padrão: 60_000.
   */
  clockSkewToleranceMs?: number;
}

export interface FieldConflict {
  field: string;
  base: SyncFieldValue | undefined;
  local: SyncFieldValue | undefined;
  remote: SyncFieldValue | undefined;
  reason: 'both-changed' | 'protected-field' | 'delete-vs-edit' | 'no-common-base' | 'simultaneous-edits';
}

export type ConflictOutcome =
  | 'no-change'
  | 'fast-forward-remote' // só o CRM mudou: aplicar remote
  | 'fast-forward-local' // só o Birthub mudou: manter/enviar local
  | 'auto-merged' // lados editaram campos diferentes (ou convergiram)
  | 'resolved-by-policy' // havia conflito e a política configurada decidiu
  | 'resolved-by-human' // quarentena decidida por pessoa identificada
  | 'quarantined'; // aguarda decisão humana; nada foi sobrescrito

export interface ConflictAuditEvent {
  /** Determinística: reprocessar o mesmo trio gera a mesma chave (idempotência). */
  idempotencyKey: string;
  tenantId: string;
  connectionId: string;
  entityKind: string;
  externalId: string;
  outcome: ConflictOutcome;
  strategyApplied: ConflictStrategy;
  /** Nomes + hashes, sem valores (sem PII na trilha). */
  autoMergedFields: string[];
  policyResolvedFields: string[];
  quarantinedFields: string[];
  hashes: { base: string | null; local: string; remote: string };
  decidedBy: 'policy' | 'human' | null;
  decidedByActorId?: string;
  decidedAt?: string;
}

export interface ConflictResolution {
  outcome: ConflictOutcome;
  /**
   * Campos resultantes seguros para aplicar. Em quarentena, campos em
   * conflito mantêm o valor da BASE (nenhum lado sobrescreve o outro) e os
   * campos sem conflito já vêm mesclados.
   */
  mergedFields: Record<string, SyncFieldValue>;
  conflicts: FieldConflict[];
  audit: ConflictAuditEvent;
}

export interface ResolveConflictInput {
  /** Última base comum; null = nunca sincronizado / base perdida. */
  base: SyncRecordSnapshot | null;
  local: SyncRecordSnapshot;
  remote: SyncRecordSnapshot;
  policy?: ConflictPolicy;
}

/** JSON canônico: chaves ordenadas, para hash/comparação estáveis. */
export function canonicalStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

export function hashSnapshot(snapshot: SyncRecordSnapshot | null): string | null {
  if (!snapshot) return null;
  return createHash('sha256')
    .update(canonicalStringify({ fields: snapshot.fields, deleted: snapshot.deleted ?? false }))
    .digest('hex');
}

function sameValue(a: SyncFieldValue | undefined, b: SyncFieldValue | undefined): boolean {
  return canonicalStringify(a) === canonicalStringify(b);
}

function assertSameRecord(input: ResolveConflictInput): void {
  const { base, local, remote } = input;
  for (const [name, snap] of [['local', local], ['remote', remote], ['base', base]] as const) {
    if (!snap) continue;
    if (
      snap.tenantId !== local.tenantId ||
      snap.connectionId !== local.connectionId ||
      snap.entityKind !== local.entityKind ||
      snap.externalId !== local.externalId
    ) {
      throw new Error(
        `sync-conflicts: snapshot ${name} não é do mesmo registro/tenant ` +
          `(${snap.tenantId}/${snap.connectionId}/${snap.entityKind}/${snap.externalId} ≠ ` +
          `${local.tenantId}/${local.connectionId}/${local.entityKind}/${local.externalId})`,
      );
    }
  }
}

const DEFAULT_CLOCK_SKEW_MS = 60_000;

/**
 * Detecta e (quando a política permite) resolve o conflito entre a edição
 * local (Birthub) e a remota (CRM) do mesmo registro.
 */
export function resolveSyncConflict(input: ResolveConflictInput): ConflictResolution {
  assertSameRecord(input);
  const { base, local, remote } = input;
  const policy = input.policy ?? {};
  const strategy: ConflictStrategy = policy.strategy ?? 'manual';
  const protectedFields = new Set(policy.protectedFields ?? []);
  const skewMs = policy.clockSkewToleranceMs ?? DEFAULT_CLOCK_SKEW_MS;

  const hashes = { base: hashSnapshot(base), local: hashSnapshot(local)!, remote: hashSnapshot(remote)! };
  const idempotencyKey = createHash('sha256')
    .update(
      [local.tenantId, local.connectionId, local.entityKind, local.externalId, hashes.base ?? 'null', hashes.local, hashes.remote].join('|'),
    )
    .digest('hex');

  const finish = (
    outcome: ConflictOutcome,
    mergedFields: Record<string, SyncFieldValue>,
    conflicts: FieldConflict[],
    autoMergedFields: string[],
    policyResolvedFields: string[],
  ): ConflictResolution => ({
    outcome,
    mergedFields,
    conflicts,
    audit: {
      idempotencyKey,
      tenantId: local.tenantId,
      connectionId: local.connectionId,
      entityKind: local.entityKind,
      externalId: local.externalId,
      outcome,
      strategyApplied: strategy,
      autoMergedFields: [...autoMergedFields].sort(),
      policyResolvedFields: [...policyResolvedFields].sort(),
      quarantinedFields: conflicts.map((c) => c.field).sort(),
      hashes,
      decidedBy: outcome === 'resolved-by-policy' ? 'policy' : null,
    },
  });

  // Idênticos dos dois lados: nada a fazer, mesmo sem base.
  if (hashes.local === hashes.remote) {
    const outcome: ConflictOutcome = base && hashes.base === hashes.local ? 'no-change' : 'auto-merged';
    return finish(outcome, { ...local.fields }, [], [], []);
  }

  // Exclusão × edição: destrutivo demais para qualquer política automática.
  const localDeleted = local.deleted ?? false;
  const remoteDeleted = remote.deleted ?? false;
  if (localDeleted !== remoteDeleted) {
    const editedSideChanged = base
      ? (localDeleted ? hashes.remote !== hashes.base : hashes.local !== hashes.base)
      : true;
    if (editedSideChanged) {
      const conflict: FieldConflict = {
        field: '__deleted__',
        base: base?.deleted ?? false,
        local: localDeleted,
        remote: remoteDeleted,
        reason: 'delete-vs-edit',
      };
      // Mantém o estado local intacto até decisão humana (nada some sozinho).
      return finish('quarantined', { ...local.fields }, [conflict], [], []);
    }
    // Um lado excluiu e o outro não mexeu desde a base: exclusão propaga.
    const winner = localDeleted ? local : remote;
    return finish(localDeleted ? 'fast-forward-local' : 'fast-forward-remote', { ...winner.fields }, [], [], []);
  }

  // Sem base comum não dá para provar quem mudou o quê: quarentena dos
  // campos divergentes, nunca "último a escrever vence" silencioso.
  if (!base) {
    const conflicts: FieldConflict[] = [];
    const merged: Record<string, SyncFieldValue> = { ...local.fields };
    for (const field of new Set([...Object.keys(local.fields), ...Object.keys(remote.fields)])) {
      if (!sameValue(local.fields[field], remote.fields[field])) {
        conflicts.push({ field, base: undefined, local: local.fields[field], remote: remote.fields[field], reason: 'no-common-base' });
      }
    }
    return finish('quarantined', merged, conflicts, [], []);
  }

  const localChanged = hashes.local !== hashes.base;
  const remoteChanged = hashes.remote !== hashes.base;
  if (!localChanged && !remoteChanged) return finish('no-change', { ...base.fields }, [], [], []);
  if (!localChanged) return finish('fast-forward-remote', { ...remote.fields }, [], [], []);
  if (!remoteChanged) return finish('fast-forward-local', { ...local.fields }, [], [], []);

  // Os dois lados mudaram: merge campo a campo contra a base.
  const merged: Record<string, SyncFieldValue> = {};
  const conflicts: FieldConflict[] = [];
  const autoMerged: string[] = [];
  const policyResolved: string[] = [];

  const fields = new Set([...Object.keys(base.fields), ...Object.keys(local.fields), ...Object.keys(remote.fields)]);
  for (const field of fields) {
    const b = base.fields[field];
    const l = local.fields[field];
    const r = remote.fields[field];
    const localTouched = !sameValue(l, b);
    const remoteTouched = !sameValue(r, b);

    if (!localTouched && !remoteTouched) {
      if (b !== undefined) merged[field] = b;
    } else if (localTouched && !remoteTouched) {
      if (l !== undefined) merged[field] = l;
      autoMerged.push(field);
    } else if (!localTouched && remoteTouched) {
      if (r !== undefined) merged[field] = r;
      autoMerged.push(field);
    } else if (sameValue(l, r)) {
      if (l !== undefined) merged[field] = l; // convergência: mesmo valor
      autoMerged.push(field);
    } else {
      // Conflito real neste campo. Política decide — ou não.
      const fieldStrategy = policy.fieldStrategies?.[field] ?? strategy;
      const decide = (winner: SyncFieldValue | undefined): void => {
        if (winner !== undefined) merged[field] = winner;
        policyResolved.push(field);
      };
      if (protectedFields.has(field) || fieldStrategy === 'manual') {
        if (b !== undefined) merged[field] = b; // base preservada até decisão
        conflicts.push({ field, base: b, local: l, remote: r, reason: protectedFields.has(field) ? 'protected-field' : 'both-changed' });
      } else if (fieldStrategy === 'crm-wins') {
        decide(r);
      } else if (fieldStrategy === 'birthub-wins') {
        decide(l);
      } else {
        // last-write-wins: exige os dois carimbos e distância > tolerância.
        const lt = local.updatedAt ? Date.parse(local.updatedAt) : NaN;
        const rt = remote.updatedAt ? Date.parse(remote.updatedAt) : NaN;
        if (Number.isNaN(lt) || Number.isNaN(rt) || Math.abs(lt - rt) <= skewMs) {
          if (b !== undefined) merged[field] = b;
          conflicts.push({ field, base: b, local: l, remote: r, reason: 'simultaneous-edits' });
        } else {
          decide(lt > rt ? l : r);
        }
      }
    }
  }

  if (conflicts.length > 0) return finish('quarantined', merged, conflicts, autoMerged, policyResolved);
  return finish(policyResolved.length > 0 ? 'resolved-by-policy' : 'auto-merged', merged, [], autoMerged, policyResolved);
}

export type HumanChoice = 'local' | 'remote' | { value: SyncFieldValue };

export interface HumanDecisionInput {
  resolution: ConflictResolution;
  /** Escolha por campo em quarentena; todos os campos são obrigatórios. */
  choices: Record<string, HumanChoice>;
  actorId: string;
  /** ISO 8601 injetado por quem chama (módulo puro, sem relógio próprio). */
  decidedAt: string;
}

/**
 * Aplica a decisão humana sobre uma quarentena. Falha fechado: campo sem
 * escolha, escolha para campo que não está em conflito ou ator vazio são
 * erros — decisão parcial nunca é aplicada pela metade.
 */
export function applyHumanDecision(input: HumanDecisionInput): ConflictResolution {
  const { resolution, choices, actorId, decidedAt } = input;
  if (resolution.outcome !== 'quarantined') {
    throw new Error(`sync-conflicts: decisão humana só se aplica a quarentena (outcome=${resolution.outcome})`);
  }
  if (!actorId.trim()) throw new Error('sync-conflicts: actorId é obrigatório para decisão humana');
  if (Number.isNaN(Date.parse(decidedAt))) throw new Error('sync-conflicts: decidedAt inválido (esperado ISO 8601)');

  const conflictFields = new Set(resolution.conflicts.map((c) => c.field));
  for (const field of Object.keys(choices)) {
    if (!conflictFields.has(field)) throw new Error(`sync-conflicts: escolha para campo fora de conflito: ${field}`);
  }
  const missing = [...conflictFields].filter((f) => !(f in choices));
  if (missing.length > 0) throw new Error(`sync-conflicts: decisão incompleta, faltam campos: ${missing.sort().join(', ')}`);

  const mergedFields = { ...resolution.mergedFields };
  for (const conflict of resolution.conflicts) {
    if (conflict.field === '__deleted__') continue; // exclusão: quem chama aplica o tombstone/edição conforme a escolha registrada
    const choice = choices[conflict.field];
    const value = choice === 'local' ? conflict.local : choice === 'remote' ? conflict.remote : choice.value;
    if (value === undefined) delete mergedFields[conflict.field];
    else mergedFields[conflict.field] = value;
  }

  return {
    outcome: 'resolved-by-human',
    mergedFields,
    conflicts: [],
    audit: {
      ...resolution.audit,
      outcome: 'resolved-by-human',
      quarantinedFields: [],
      policyResolvedFields: [...conflictFields].sort(),
      decidedBy: 'human',
      decidedByActorId: actorId,
      decidedAt,
    },
  };
}
