import type {
  ContactMergePlan,
  DuplicateMatchReason,
  ScoredDuplicateMatch,
} from './dedup.service.js';

/**
 * Fatia 1a do desenho `docs/architecture/CRM-DEDUP-DESIGN-48.md` (G4 Silas
 * APROVADO COM RESSALVAS em b45475b2) — núcleo puro, sem I/O, sem schema:
 *
 * - R1 (limiar/falso positivo medidos): tiers de confiança por razão,
 *   agrupamento union-find com tier do elo mais fraco, pré-seleção só para
 *   grupo inteiro em chave forte e métricas precisão/recall sobre pares
 *   sintéticos rotulados (`evaluateMatchPairs`).
 * - R2 (reversão prova vínculos): journal de merge com relações movidas
 *   por id + plano de reversão que devolve só essas relações e recusa
 *   sobrescrever campo editado depois do merge (`REVERT_CONFLICT`).
 *
 * Executor com banco/RLS, rotas e UI são fatias seguintes (donos de
 * schema/rotas fora de `crm/deduplication/**`).
 */

export type DedupConfidenceTier = 'A' | 'A-' | 'B' | 'C';

const TIER_RANK: Record<DedupConfidenceTier, number> = { A: 3, 'A-': 2, B: 1, C: 0 };

/**
 * Tier por evidência (desenho §3.1): e-mail/documento são chave forte (A);
 * telefone E.164 é A- porque telefone pode ser compartilhado
 * (recepção/família); nome fonético/fuzzy é sinal fraco (C), só revisão.
 * Um par com várias razões fica com o tier da razão mais forte.
 */
export function tierForReasons(reasons: readonly DuplicateMatchReason[]): DedupConfidenceTier {
  if (reasons.includes('EMAIL') || reasons.includes('DOCUMENT')) return 'A';
  if (reasons.includes('PHONE_E164')) return 'A-';
  return 'C';
}

export interface DedupGroupMember {
  id: string;
  /** Melhor tier de aresta que liga este membro ao grupo. */
  bestTier: DedupConfidenceTier;
}

export interface DedupGroup {
  organizationId: string;
  memberIds: string[];
  members: DedupGroupMember[];
  matches: ScoredDuplicateMatch[];
  /** Tier do elo mais fraco: cadeia A+C não vira grupo A. */
  tier: DedupConfidenceTier;
  /** Só grupo inteiro em chave forte (A/A-) nasce pré-selecionado. */
  preselected: boolean;
}

/**
 * Agrupa pares pontuados em grupos (union-find) por tenant. Pares de
 * tenants diferentes nunca se fundem no mesmo grupo, mesmo que um id se
 * repita entre organizações.
 */
export function buildDuplicateGroups(matches: readonly ScoredDuplicateMatch[]): DedupGroup[] {
  const parent = new Map<string, string>();
  const key = (org: string, id: string) => `${org}\u0000${id}`;
  const find = (k: string): string => {
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    let cur = k;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur) as string;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const ensure = (k: string) => {
    if (!parent.has(k)) parent.set(k, k);
  };

  for (const m of matches) {
    const a = key(m.organizationId, m.primaryId);
    const b = key(m.organizationId, m.duplicateId);
    ensure(a);
    ensure(b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  }

  const byRoot = new Map<string, ScoredDuplicateMatch[]>();
  for (const m of matches) {
    const root = find(key(m.organizationId, m.primaryId));
    byRoot.set(root, [...(byRoot.get(root) ?? []), m]);
  }

  const groups: DedupGroup[] = [];
  for (const groupMatches of byRoot.values()) {
    const organizationId = groupMatches[0].organizationId;
    const bestTierById = new Map<string, DedupConfidenceTier>();
    for (const m of groupMatches) {
      const tier = tierForReasons(m.reasons);
      for (const id of [m.primaryId, m.duplicateId]) {
        const current = bestTierById.get(id);
        if (!current || TIER_RANK[tier] > TIER_RANK[current]) bestTierById.set(id, tier);
      }
    }
    const memberIds = [...bestTierById.keys()].sort();
    const members = memberIds.map((id) => ({
      id,
      bestTier: bestTierById.get(id) as DedupConfidenceTier,
    }));
    const tier = members.reduce<DedupConfidenceTier>(
      (weakest, member) =>
        TIER_RANK[member.bestTier] < TIER_RANK[weakest] ? member.bestTier : weakest,
      'A',
    );
    groups.push({
      organizationId,
      memberIds,
      members,
      matches: groupMatches,
      tier,
      preselected: TIER_RANK[tier] >= TIER_RANK['A-'],
    });
  }
  return groups.sort((a, b) => a.memberIds[0].localeCompare(b.memberIds[0]));
}

export interface SurvivorCandidate {
  id: string;
  /** Campos escalares preenchidos contam para completude. */
  fields: Record<string, string | null | undefined>;
  /** Vínculo externo (ex.: bitrixContactId) presente. */
  hasExternalId?: boolean;
  /** Nº de relações/histórico (leads, atividades, notas...). */
  relationCount?: number;
  createdAt: string;
}

/**
 * Sobrevivente sugerido, determinístico e explicável (desenho §4):
 * vínculo externo > completude > relações > mais antigo > id.
 * Retorna também o motivo de cada candidato para a prévia mostrar.
 */
export function suggestSurvivor(candidates: readonly SurvivorCandidate[]): {
  survivorId: string;
  ranking: Array<{ id: string; score: number; reasons: string[] }>;
} {
  if (candidates.length === 0) throw new Error('suggestSurvivor: no candidates');
  const ranking = candidates.map((c) => {
    const filled = Object.values(c.fields).filter(
      (v) => v !== null && v !== undefined && v.trim() !== '',
    ).length;
    const relations = c.relationCount ?? 0;
    const score = (c.hasExternalId ? 1000 : 0) + filled * 10 + Math.min(relations, 99);
    const reasons: string[] = [];
    if (c.hasExternalId) reasons.push('vinculo-externo');
    reasons.push(`campos-preenchidos:${filled}`, `relacoes:${relations}`);
    return { id: c.id, score, reasons, createdAt: c.createdAt };
  });
  ranking.sort(
    (a, b) =>
      b.score - a.score || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  return {
    survivorId: ranking[0].id,
    ranking: ranking.map(({ id, score, reasons }) => ({ id, score, reasons })),
  };
}

/** Hash determinístico curto (FNV-1a) — fingerprint, não segurança. */
export function dedupFingerprint(parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  const input = parts.join('\u0000');
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Fingerprint de grupo ignorado (falso positivo): tenant + ids ordenados
 * + chaves fortes normalizadas. Se a chave forte mudar, o fingerprint
 * muda e o grupo volta para a fila (desenho §5.3).
 */
export function ignoreFingerprint(
  organizationId: string,
  memberIds: readonly string[],
  strongKeys: readonly string[],
): string {
  return dedupFingerprint([organizationId, ...[...memberIds].sort(), ...[...strongKeys].sort()]);
}

/**
 * Hash do plano de prévia (desenho §5.1): executar exige o mesmo hash;
 * qualquer edição de registro do grupo (updatedAt) invalida o plano.
 */
export function planHash(
  organizationId: string,
  records: readonly { id: string; updatedAt: string }[],
): string {
  const sorted = [...records].sort((a, b) => a.id.localeCompare(b.id));
  return dedupFingerprint([organizationId, ...sorted.map((r) => `${r.id}@${r.updatedAt}`)]);
}

/* ------------------------------------------------------------------ */
/* Journal de merge + reversão (R2 do G4)                              */
/* ------------------------------------------------------------------ */

export interface MovedRelation {
  /** Tipo da relação: 'lead' | 'activity' | 'note' | 'deal' | ... */
  type: string;
  id: string;
  fromId: string;
  toId: string;
}

export interface DedupMergeJournal {
  organizationId: string;
  survivorId: string;
  duplicateId: string;
  /** Snapshot dos campos do sobrevivente antes do merge. */
  survivorFieldsBefore: Record<string, string | null>;
  /** Snapshot dos campos do duplicado antes do merge. */
  duplicateFieldsBefore: Record<string, string | null>;
  /** Campos resultantes aplicados no sobrevivente. */
  survivorFieldsAfter: Record<string, string | null>;
  conflicts: string[];
  /** Relações movidas, com id — a reversão devolve só estas. */
  movedRelations: MovedRelation[];
  /** IDs externos absorvidos do duplicado (alias anti-recriação). */
  absorbedExternalIds: string[];
  idempotencyKey: string;
}

export function buildMergeJournal(input: {
  plan: ContactMergePlan;
  survivorFieldsBefore: Record<string, string | null>;
  duplicateFieldsBefore: Record<string, string | null>;
  movedRelations: readonly Omit<MovedRelation, 'fromId' | 'toId'>[];
  absorbedExternalIds?: readonly string[];
  idempotencyKey: string;
}): DedupMergeJournal {
  const { plan } = input;
  const survivorFieldsAfter: Record<string, string | null> = {};
  for (const field of plan.fields) survivorFieldsAfter[field.field] = field.value;
  return {
    organizationId: plan.organizationId,
    survivorId: plan.survivorId,
    duplicateId: plan.duplicateId,
    survivorFieldsBefore: { ...input.survivorFieldsBefore },
    duplicateFieldsBefore: { ...input.duplicateFieldsBefore },
    survivorFieldsAfter,
    conflicts: [...plan.conflicts],
    movedRelations: input.movedRelations.map((r) => ({
      ...r,
      fromId: plan.duplicateId,
      toId: plan.survivorId,
    })),
    absorbedExternalIds: [...(input.absorbedExternalIds ?? [])],
    idempotencyKey: input.idempotencyKey,
  };
}

export type RevertPlan =
  | {
      status: 'READY';
      restoreDuplicateId: string;
      duplicateFields: Record<string, string | null>;
      survivorFields: Record<string, string | null>;
      relationsBack: MovedRelation[];
      releaseExternalIds: string[];
    }
  | { status: 'REVERT_CONFLICT'; changedFields: string[] };

/**
 * Plano de reversão: restaura duplicado e campos do sobrevivente ao
 * snapshot e devolve só as relações do journal. Se algum campo aplicado
 * pelo merge foi editado depois, para com REVERT_CONFLICT — nunca
 * sobrescreve trabalho novo (desenho §5.2, caso DEDUP-19).
 */
export function planRevert(
  journal: DedupMergeJournal,
  currentSurvivorFields: Record<string, string | null | undefined>,
): RevertPlan {
  const changedFields: string[] = [];
  for (const [field, applied] of Object.entries(journal.survivorFieldsAfter)) {
    const current = currentSurvivorFields[field] ?? null;
    if (current !== applied) changedFields.push(field);
  }
  if (changedFields.length > 0) {
    return { status: 'REVERT_CONFLICT', changedFields: changedFields.sort() };
  }
  return {
    status: 'READY',
    restoreDuplicateId: journal.duplicateId,
    duplicateFields: { ...journal.duplicateFieldsBefore },
    survivorFields: { ...journal.survivorFieldsBefore },
    relationsBack: journal.movedRelations.map((r) => ({
      type: r.type,
      id: r.id,
      fromId: r.toId,
      toId: r.fromId,
    })),
    releaseExternalIds: [...journal.absorbedExternalIds],
  };
}

/* ------------------------------------------------------------------ */
/* Métricas sobre pares rotulados (R1 do G4)                           */
/* ------------------------------------------------------------------ */

export interface MatchPair {
  aId: string;
  bId: string;
}

const pairKey = (p: MatchPair) => [p.aId, p.bId].sort().join('\u0000');

export interface MatchMetrics {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1: number;
}

/** Precisão/recall de pares previstos contra pares verdadeiros rotulados. */
export function evaluateMatchPairs(
  predicted: readonly MatchPair[],
  truth: readonly MatchPair[],
): MatchMetrics {
  const predictedKeys = new Set(predicted.map(pairKey));
  const truthKeys = new Set(truth.map(pairKey));
  let tp = 0;
  for (const k of predictedKeys) if (truthKeys.has(k)) tp++;
  const fp = predictedKeys.size - tp;
  const fn = truthKeys.size - tp;
  const precision = predictedKeys.size === 0 ? 1 : tp / predictedKeys.size;
  const recall = truthKeys.size === 0 ? 1 : tp / truthKeys.size;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { truePositives: tp, falsePositives: fp, falseNegatives: fn, precision, recall, f1 };
}
