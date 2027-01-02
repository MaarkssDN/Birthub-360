/**
 * Núcleo compartilhado Lead/Company do unmerge de dedup (ID223/unmerge #1448).
 * Extraído para eliminar a duplicação Sonar entre os dois serviços sem mudar
 * contrato: mensagens de erro, teto de IDs da trilha e guardas são os mesmos;
 * cada serviço só injeta nomes (função/entidade) e o escopo de tenant das
 * relações. Trilha é entrada não confiável: forma/tipos/coerência validados
 * antes de qualquer escrita.
 */

export interface DedupUnmergePlan {
  survivorId: string;
  duplicateIds: string[];
  /** relation -> duplicateId -> ids das linhas que voltam para aquele duplicado. */
  reassignedIds: Record<string, Record<string, string[]>>;
  reassignedIdsTruncated: boolean;
}

export interface DedupRelationDelegate {
  findMany: (args: {
    where: Record<string, unknown>;
    select: Record<string, boolean>;
    take: number;
  }) => Promise<Array<Record<string, unknown>>>;
  updateMany: (args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => Promise<{ count: number } | null | undefined>;
}

export const MAX_REASSIGNED_IDS_IN_AUDIT = 5000;

interface PlanLabels {
  /** Nome público da função chamadora, prefixo das mensagens. */
  fn: string;
  /** Ação da trilha de merge, ex.: LEAD_MERGE / COMPANY_MERGE. */
  mergeAction: string;
  /** Sufixo da mensagem de relação incompleta (Company declara reversão manual). */
  incompleteRelationSuffix?: string;
}

/**
 * Lê a trilha de merge (details JSON do AuditLog) e monta o plano de unmerge.
 * Rejeita: sem details, JSON inválido, sobrevivente/duplicados incoerentes
 * (inclui duplicado repetido e sobrevivente entre duplicados), trilha
 * truncada e formato antigo plano (IDs sem duplicado de origem).
 */
export function planDedupUnmerge(
  detailsJson: string | null | undefined,
  labels: PlanLabels,
): DedupUnmergePlan {
  const { fn, mergeAction } = labels;
  if (!detailsJson) throw new Error(`${fn}: trilha sem details`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(detailsJson);
  } catch {
    throw new Error(`${fn}: details não é JSON válido`);
  }
  const after = (parsed as { afterState?: Record<string, unknown> } | null)?.afterState;
  const duplicateIds = after?.duplicateIds;
  if (
    !after ||
    typeof after.survivorId !== 'string' ||
    after.survivorId.length === 0 ||
    !Array.isArray(duplicateIds) ||
    duplicateIds.length === 0 ||
    !duplicateIds.every((id: unknown) => typeof id === 'string' && id.length > 0) ||
    new Set(duplicateIds).size !== duplicateIds.length ||
    duplicateIds.includes(after.survivorId)
  ) {
    throw new Error(`${fn}: trilha ${mergeAction} incompleta`);
  }
  if (after.reassignedIdsTruncated) {
    throw new Error(`${fn}: trilha truncada (teto de IDs) — reversão manual`);
  }
  const reassignedIds = (after.reassignedIds ?? {}) as Record<string, unknown>;
  if (typeof reassignedIds !== 'object' || reassignedIds === null || Array.isArray(reassignedIds)) {
    throw new Error(`${fn}: trilha ${mergeAction} incompleta`);
  }
  for (const [relation, byDuplicate] of Object.entries(reassignedIds)) {
    if (Array.isArray(byDuplicate) || typeof byDuplicate !== 'object' || byDuplicate === null) {
      throw new Error(`${fn}: trilha antiga sem IDs por duplicado em ${relation} — reversão manual`);
    }
    for (const [duplicateId, ids] of Object.entries(byDuplicate as Record<string, unknown>)) {
      if (
        !duplicateIds.includes(duplicateId) ||
        !Array.isArray(ids) ||
        !ids.every((id) => typeof id === 'string' && id.length > 0)
      ) {
        throw new Error(
          `${fn}: trilha ${mergeAction} incompleta em ${relation}${labels.incompleteRelationSuffix ?? ''}`,
        );
      }
    }
  }
  return {
    survivorId: after.survivorId,
    duplicateIds: duplicateIds as string[],
    reassignedIds: reassignedIds as DedupUnmergePlan['reassignedIds'],
    reassignedIdsTruncated: false,
  };
}

/** Relação da trilha desconhecida nesta versão aborta — reversão parcial silenciosa não. */
export function assertKnownUnmergeRelations(
  plan: DedupUnmergePlan,
  delegates: Record<string, DedupRelationDelegate | undefined>,
  labels: { fn: string; style: 'paren' | 'colon' },
): void {
  for (const relation of Object.keys(plan.reassignedIds)) {
    if (!delegates[relation]) {
      const named = labels.style === 'paren' ? `(${relation})` : `: ${relation}`;
      throw new Error(`${labels.fn}: relação desconhecida na trilha ${named} — reversão manual`);
    }
  }
}

interface ReassignForMergeArgs {
  delegates: Record<string, DedupRelationDelegate>;
  duplicateIds: string[];
  survivorId: string;
  /** Nome da FK da relação, ex.: leadId / companyId. */
  foreignKey: string;
  /** Where de captura/update da relação (escopo de tenant é do chamador). */
  whereFor: (relation: string) => Record<string, unknown>;
  /** Contagens pré-existentes a preservar (Company: Account Intelligence). */
  initialCounts?: Record<string, number>;
}

/**
 * Merge: captura os IDs reatribuídos por relação E por duplicado de origem
 * (teto total com flag de truncamento — é o que permite o unmerge sem tabela
 * nova) e reatribui tudo ao sobrevivente, relação a relação, na transação do
 * chamador. Linhas cujo FK não é um duplicado conhecido não entram na trilha.
 */
export async function reassignRelationsForMerge(args: ReassignForMergeArgs): Promise<{
  counts: Record<string, number>;
  reassignedIds: DedupUnmergePlan['reassignedIds'];
  reassignedIdsTruncated: boolean;
}> {
  const counts: Record<string, number> = { ...(args.initialCounts ?? {}) };
  const reassignedIds: DedupUnmergePlan['reassignedIds'] = {};
  let reassignedIdsTotal = 0;
  let reassignedIdsTruncated = false;
  for (const [relation, delegate] of Object.entries(args.delegates)) {
    const where = args.whereFor(relation);
    if (!reassignedIdsTruncated) {
      const remaining = MAX_REASSIGNED_IDS_IN_AUDIT - reassignedIdsTotal;
      const rows = await delegate.findMany({
        where,
        select: { id: true, [args.foreignKey]: true },
        take: remaining + 1,
      });
      if (rows.length > remaining) reassignedIdsTruncated = true;
      const kept = rows.slice(0, remaining);
      for (const row of kept) {
        const ownerId = row[args.foreignKey];
        if (typeof ownerId !== 'string' || !args.duplicateIds.includes(ownerId)) continue;
        reassignedIds[relation] ??= {};
        reassignedIds[relation][ownerId] ??= [];
        reassignedIds[relation][ownerId].push(row.id as string);
      }
      reassignedIdsTotal += kept.length;
    }
    const result = await delegate.updateMany({
      where,
      data: { [args.foreignKey]: args.survivorId },
    });
    counts[relation] = result?.count ?? 0;
  }
  return { counts, reassignedIds, reassignedIdsTruncated };
}

interface RestoreForUnmergeArgs {
  plan: DedupUnmergePlan;
  delegates: Record<string, DedupRelationDelegate | undefined>;
  foreignKey: string;
  /** Where das linhas que voltam (só as que ainda apontam ao sobrevivente). */
  whereFor: (relation: string, ids: string[]) => Record<string, unknown>;
  labels: { fn: string; style: 'paren' | 'colon' };
}

/** Unmerge: devolve cada linha ao duplicado de origem; conta por relação. */
export async function restoreRelationsForUnmerge(
  args: RestoreForUnmergeArgs,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [relation, byDuplicate] of Object.entries(args.plan.reassignedIds)) {
    const delegate = args.delegates[relation];
    if (!delegate) {
      const named = args.labels.style === 'paren' ? `(${relation})` : `: ${relation}`;
      throw new Error(
        `${args.labels.fn}: relação desconhecida na trilha ${named} — reversão manual`,
      );
    }
    let relationCount = 0;
    for (const [duplicateId, ids] of Object.entries(byDuplicate)) {
      if (ids.length === 0) continue;
      const result = await delegate.updateMany({
        where: args.whereFor(relation, ids),
        data: { [args.foreignKey]: duplicateId },
      });
      relationCount += result?.count ?? 0;
    }
    counts[relation] = relationCount;
  }
  return counts;
}

/** Chave estável do grupo confirmado preview→merge (ordenação determinística). */
export function confirmedGroupKey(survivorId: string, duplicateIds: string[]): string {
  return `${survivorId}|${[...duplicateIds].sort((a, b) => a.localeCompare(b)).join(',')}`;
}
