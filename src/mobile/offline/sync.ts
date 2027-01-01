export interface VersionedEntitySnapshot<T extends Record<string, unknown>> {
  id: string;
  tenantId: string;
  fields: T;
  /** Timestamp (epoch ms) da última alteração de cada campo */
  fieldTimestamps: Partial<Record<keyof T, number>>;
}

export interface FieldLevelMergeResult<T extends Record<string, unknown>> {
  mergedFields: T;
  mergedFieldTimestamps: Partial<Record<keyof T, number>>;
  resolvedFromLocal: (keyof T)[];
  resolvedFromRemote: (keyof T)[];
  conflictingFieldsResolvedByTimestamp: (keyof T)[];
  /**
   * Campos alterados nos dois lados com o MESMO timestamp e valores
   * divergentes. Não foram resolvidos: `mergedFields` preserva o valor da
   * base e quem chama deve pedir resolução explícita (tela de conflito)
   * em vez de sincronizar uma escolha silenciosa.
   */
  unresolvedConflicts: (keyof T)[];
}

/** Igualdade profunda para valores JSON-like (objetos/arrays aninhados). */
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => deepEqual(item, b[index]))
    );
  }
  const aKeys = Object.keys(a as Record<string, unknown>);
  const bKeys = Object.keys(b as Record<string, unknown>);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) =>
      deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

/** Cópia profunda JSON-like: o resultado nunca compartilha referência com os snapshots. */
function cloneValue<V>(value: V): V {
  if (value instanceof Date) {
    return new Date(value.getTime()) as V;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as V;
  }
  if (typeof value === 'object' && value !== null) {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      // defineProperty: chave "__proto__" vinda de JSON vira propriedade
      // própria, nunca polui o protótipo do resultado.
      Object.defineProperty(copy, key, {
        value: cloneValue(item),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return copy as V;
  }
  return value;
}

function requireScope<T extends Record<string, unknown>>(
  snapshot: VersionedEntitySnapshot<T>,
  label: string,
): void {
  if (!snapshot.id?.trim() || !snapshot.tenantId?.trim()) {
    throw new Error(
      `Snapshot offline "${label}" sem id/tenantId válido: merge recusado (fail-closed).`,
    );
  }
  for (const [field, ts] of Object.entries(snapshot.fieldTimestamps)) {
    if (ts !== undefined && (!Number.isFinite(ts) || ts < 0)) {
      throw new Error(
        `Timestamp inválido no snapshot offline "${label}" para o campo "${field}": ${String(ts)}.`,
      );
    }
  }
}

function requireChangedTimestamp<T extends Record<string, unknown>>(
  snapshot: VersionedEntitySnapshot<T>,
  key: keyof T,
  label: string,
): number {
  const ts = snapshot.fieldTimestamps[key];
  if (ts === undefined) {
    throw new Error(
      `Campo "${String(key)}" alterado no snapshot "${label}" sem fieldTimestamp: ` +
        'sem relógio não há como decidir o conflito com verdade; merge recusado.',
    );
  }
  return ts;
}

/**
 * Reconcilia edições offline concorrentes em nível de campo (field-level 3-way merge):
 * - Se apenas o dispositivo local alterou o campo em relação à base → preserva o valor local;
 * - Se apenas o servidor remoto alterou o campo em relação à base → preserva o valor remoto;
 * - Se ambos alteraram o MESMO campo com valores diferentes → vence a alteração com maior
 *   timestamp de campo (`fieldTimestamps[field]`), sem sobrescrever os demais campos do registro!
 * - Empate de timestamp com valores divergentes → conflito NÃO resolvido
 *   (`unresolvedConflicts`), preservando o valor da base. Antes o local vencia
 *   em silêncio e o campo era reportado como "resolvido por timestamp".
 * - Comparação é profunda: objeto/array com mesmo conteúdo e outra referência
 *   não é mudança nem conflito.
 */
export function reconcileOfflineFieldLevelMerge<T extends Record<string, unknown>>(params: {
  base: VersionedEntitySnapshot<T>;
  local: VersionedEntitySnapshot<T>;
  remote: VersionedEntitySnapshot<T>;
}): FieldLevelMergeResult<T> {
  const { base, local, remote } = params;
  requireScope(base, 'base');
  requireScope(local, 'local');
  requireScope(remote, 'remote');
  if (
    local.tenantId.trim() !== remote.tenantId.trim() ||
    local.id.trim() !== remote.id.trim() ||
    base.tenantId.trim() !== local.tenantId.trim() ||
    base.id.trim() !== local.id.trim()
  ) {
    throw new Error('Não é permitido mesclar registros offline de tenants ou IDs distintos.');
  }

  const allKeys = new Set<keyof T>([
    ...(Object.keys(base.fields) as (keyof T)[]),
    ...(Object.keys(local.fields) as (keyof T)[]),
    ...(Object.keys(remote.fields) as (keyof T)[]),
  ]);

  const mergedFields = cloneValue({ ...base.fields }) as T;
  const setField = (key: keyof T, value: unknown): void => {
    Object.defineProperty(mergedFields, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
  const mergedFieldTimestamps: Partial<Record<keyof T, number>> = { ...base.fieldTimestamps };
  const resolvedFromLocal: (keyof T)[] = [];
  const resolvedFromRemote: (keyof T)[] = [];
  const conflictingFieldsResolvedByTimestamp: (keyof T)[] = [];
  const unresolvedConflicts: (keyof T)[] = [];

  for (const key of allKeys) {
    const baseVal = base.fields[key];
    const localVal = local.fields[key];
    const remoteVal = remote.fields[key];

    const localChanged = !deepEqual(localVal, baseVal);
    const remoteChanged = !deepEqual(remoteVal, baseVal);

    if (!localChanged && !remoteChanged) {
      // Valor igual nos três lados, mas relógios podem ter avançado (touch
      // sem mudança de valor): o timestamp mesclado é o mais novo conhecido,
      // senão um merge futuro perderia para um relógio mais velho que o real.
      const known = [
        base.fieldTimestamps[key],
        local.fieldTimestamps[key],
        remote.fieldTimestamps[key],
      ].filter((ts): ts is number => ts !== undefined);
      if (known.length > 0) {
        mergedFieldTimestamps[key] = Math.max(...known);
      }
      continue;
    }

    if (localChanged && !remoteChanged) {
      setField(key, cloneValue(localVal));
      mergedFieldTimestamps[key] = requireChangedTimestamp(local, key, 'local');
      resolvedFromLocal.push(key);
    } else if (!localChanged && remoteChanged) {
      setField(key, cloneValue(remoteVal));
      mergedFieldTimestamps[key] = requireChangedTimestamp(remote, key, 'remote');
      resolvedFromRemote.push(key);
    } else if (localChanged && remoteChanged) {
      const localTs = requireChangedTimestamp(local, key, 'local');
      const remoteTs = requireChangedTimestamp(remote, key, 'remote');
      if (deepEqual(localVal, remoteVal)) {
        setField(key, cloneValue(localVal));
        mergedFieldTimestamps[key] = Math.max(localTs, remoteTs);
      } else if (localTs === remoteTs) {
        // Empate real: nenhum relógio decide. Preserva a base e expõe o
        // conflito em vez de fingir resolução.
        unresolvedConflicts.push(key);
      } else {
        conflictingFieldsResolvedByTimestamp.push(key);
        if (localTs > remoteTs) {
          setField(key, cloneValue(localVal));
          mergedFieldTimestamps[key] = localTs;
          resolvedFromLocal.push(key);
        } else {
          setField(key, cloneValue(remoteVal));
          mergedFieldTimestamps[key] = remoteTs;
          resolvedFromRemote.push(key);
        }
      }
    }
  }

  // `undefined` representa campo ausente (JSON não serializa undefined): remove a chave
  // herdada do spread de `base.fields` para que uma remoção local seja refletida de fato —
  // caso contrário `'campo' in mergedFields` continuaria true com valor undefined.
  for (const key of allKeys) {
    if (mergedFields[key] === undefined) {
      delete mergedFields[key];
      delete mergedFieldTimestamps[key];
    }
  }

  return {
    mergedFields,
    mergedFieldTimestamps,
    resolvedFromLocal,
    resolvedFromRemote,
    conflictingFieldsResolvedByTimestamp,
    unresolvedConflicts,
  };
}
