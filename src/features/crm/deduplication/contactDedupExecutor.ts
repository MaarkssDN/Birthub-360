import { createHash } from 'node:crypto';
import { encryptField, decryptField } from '../../../lib/crypto/secretFields.js';
import { prisma } from '../../../lib/prisma.js';
import {
  detectScoredDuplicates,
  planContactMerge,
  type DuplicateMatchReason,
  type ScoredDuplicateMatch,
} from './dedup.service.js';
import { buildDuplicateGroups, suggestSurvivor, tierForReasons } from './dedupGroups.js';

/**
 * Fatia 1b passo 4 (Jade 48) — executor de merge de CONTATO sobre o
 * schema do Pietro (229ec833), migração da Vera (55a5c1b6) e ressalvas
 * RLS do Nilo: sem bypass (models Dedup fora da allowlist), organização
 * sempre do contexto da sessão (quem chama passa a org da sessão, nunca
 * do payload), journal persistido antes de tocar dado, relação gravada
 * como intenção antes de mover, TOCTOU por `updatedAt`, idempotência
 * por `(organizationId, idempotencyKey)`, reversão só das relações do
 * journal validando tenant, snapshot cifrado com expurgo no fim da
 * janela de 30 dias (Dora). Preview stateless (sem DedupPlan): o plano
 * expira em 30 min pelo `expiresAt` devolvido e a execução confere
 * `updatedAt` — hash não é prova.
 *
 * O cliente é injetável para teste unitário com fake em memória; o
 * padrão é o Prisma real (com RLS do tenant no contexto da requisição).
 */

export type DedupDb = any;

export const REVERT_WINDOW_DAYS = 30;
export const PREVIEW_TTL_MINUTES = 30;

const MERGE_FIELDS = [
  'name',
  'role',
  'department',
  'phone',
  'whatsapp',
  'email',
  'linkedin',
  'observations',
  'source',
  'seniority',
  'emailStatus',
  'bitrixContactId',
] as const;

/** Relações movidas no merge de contato (FKs p/ Contact no schema). */
export const CONTACT_RELATIONS = [
  { type: 'lead', delegate: 'lead', hasOrganizationId: true },
  { type: 'note', delegate: 'note', hasOrganizationId: false },
  { type: 'attachment', delegate: 'attachment', hasOrganizationId: true },
  { type: 'crmCommercialDocument', delegate: 'crmCommercialDocument', hasOrganizationId: true },
  { type: 'whatsAppMessage', delegate: 'whatsAppMessage', hasOrganizationId: true },
  { type: 'copilotoConversation', delegate: 'copilotoConversation', hasOrganizationId: true },
  { type: 'decisionMaker', delegate: 'decisionMaker', hasOrganizationId: true },
] as const;

export class DedupExecutorError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'DedupExecutorError';
  }
}

/** SHA-256 dos componentes — fingerprint/planHash persistidos (1b). */
export function sha256Fingerprint(parts: readonly string[]): string {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex');
}

const snapshotOf = (contact: Record<string, unknown>): Record<string, string | null> => {
  const out: Record<string, string | null> = {};
  for (const field of MERGE_FIELDS) {
    const value = contact[field];
    out[field] = typeof value === 'string' && value.trim() !== '' ? value : null;
  }
  return out;
};

const encryptSnapshot = (fields: Record<string, string | null>): string =>
  encryptField(JSON.stringify(fields));

const decryptSnapshot = (enc: string): Record<string, string | null> =>
  JSON.parse(decryptField(enc)) as Record<string, string | null>;

/* ------------------------------------------------------------------ */
/* Preview (stateless)                                                 */
/* ------------------------------------------------------------------ */

export interface ContactDedupPreviewGroup {
  memberIds: string[];
  tier: string;
  preselected: boolean;
  suggestedSurvivorId: string;
  reasons: DuplicateMatchReason[];
  planHash: string;
  fingerprint: string;
  strongKeys: string[];
  expiresAt: string;
  members: Array<{ id: string; updatedAt: string; companyId: string }>;
}

export async function previewContactDuplicates(
  organizationId: string,
  options: { db?: DedupDb; limit?: number; now?: Date } = {},
): Promise<{ groups: ContactDedupPreviewGroup[]; truncated: boolean }> {
  const db = options.db ?? prisma;
  const limit = options.limit ?? 2000;
  const now = options.now ?? new Date();
  const contacts = await db.contact.findMany({
    where: { organizationId, deletedAt: null },
    take: limit + 1,
    orderBy: { createdAt: 'asc' },
  });
  const truncated = contacts.length > limit;
  const rows = contacts.slice(0, limit);

  const matches: ScoredDuplicateMatch[] = detectScoredDuplicates(
    rows.map((c: DedupDb) => ({
      id: c.id,
      organizationId,
      name: c.name,
      email: c.email,
      phone: c.phone,
    })),
  );
  // Chaves fortes que o detector puro não conhece: bitrixContactId e
  // índice E.164 cruzado phone/whatsapp (tier A / A- respectivamente).
  const byKey = new Map<string, string[]>();
  const addKey = (key: string | null, id: string) => {
    if (!key) return;
    byKey.set(key, [...(byKey.get(key) ?? []), id]);
  };
  for (const c of rows) {
    addKey(c.bitrixContactId ? `bitrix:${c.bitrixContactId}` : null, c.id);
    addKey(c.phoneE164Index ? `e164:${c.phoneE164Index}` : null, c.id);
    addKey(c.whatsappE164Index ? `e164:${c.whatsappE164Index}` : null, c.id);
  }
  const seenPair = new Set(matches.map((m) => [m.primaryId, m.duplicateId].sort().join(':')));
  for (const [key, ids] of byKey) {
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        const pair = [unique[i], unique[j]].sort().join(':');
        if (seenPair.has(pair)) continue;
        seenPair.add(pair);
        matches.push({
          primaryId: unique[i],
          duplicateId: unique[j],
          organizationId,
          score: key.startsWith('bitrix:') ? 1 : 0.95,
          reasons: [key.startsWith('bitrix:') ? 'EMAIL' : 'PHONE_E164'],
        });
      }
    }
  }

  const ignores = await db.dedupIgnore.findMany({
    where: { organizationId, entityType: 'CONTACT' },
  });
  const ignoredFingerprints = new Set(ignores.map((i: DedupDb) => i.fingerprint));
  const byId = new Map<string, DedupDb>(rows.map((c: DedupDb) => [c.id, c]));

  const groups: ContactDedupPreviewGroup[] = [];
  for (const group of buildDuplicateGroups(matches)) {
    const strongKeys = [
      ...new Set(
        group.memberIds.flatMap((id) => {
          const c = byId.get(id);
          return [c?.emailIndex, c?.phoneE164Index, c?.bitrixContactId]
            .filter(Boolean)
            .map((k: string) => `k:${k}`);
        }),
      ),
    ];
    const fingerprint = sha256Fingerprint([
      organizationId,
      ...group.memberIds,
      ...strongKeys.sort(),
    ]);
    if (ignoredFingerprints.has(fingerprint)) continue;
    const reasons = [...new Set(group.matches.flatMap((m) => m.reasons))];
    const { survivorId } = suggestSurvivor(
      group.memberIds.map((id) => {
        const c = byId.get(id);
        return {
          id,
          fields: snapshotOf(c),
          hasExternalId: Boolean(c.bitrixContactId),
          createdAt: new Date(c.createdAt).toISOString(),
        };
      }),
    );
    groups.push({
      memberIds: group.memberIds,
      tier: group.tier,
      preselected: group.preselected,
      suggestedSurvivorId: survivorId,
      reasons,
      fingerprint,
      strongKeys: [...strongKeys].sort(),
      planHash: sha256Fingerprint([
        organizationId,
        ...group.memberIds.map((id) => `${id}@${new Date(byId.get(id).updatedAt).toISOString()}`),
      ]),
      expiresAt: new Date(now.getTime() + PREVIEW_TTL_MINUTES * 60_000).toISOString(),
      members: group.memberIds.map((id) => ({
        id,
        updatedAt: new Date(byId.get(id).updatedAt).toISOString(),
        companyId: byId.get(id).companyId,
      })),
    });
  }
  return { groups, truncated };
}

/* ------------------------------------------------------------------ */
/* Execução                                                            */
/* ------------------------------------------------------------------ */

export interface ExecuteContactMergeInput {
  organizationId: string;
  survivorId: string;
  duplicateId: string;
  actorId?: string;
  idempotencyKey: string;
  /** updatedAt vistos na prévia — TOCTOU recusa se mudou. */
  expectedUpdatedAt: { survivor: string; duplicate: string };
  reasons?: DuplicateMatchReason[];
  db?: DedupDb;
  now?: Date;
}

export async function executeContactMerge(input: ExecuteContactMergeInput) {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();
  const { organizationId, survivorId, duplicateId } = input;
  if (survivorId === duplicateId) {
    throw new DedupExecutorError('SELF_MERGE', 'cannot merge a contact into itself');
  }

  const existing = await db.dedupMergeJournal.findFirst({
    where: { organizationId, idempotencyKey: input.idempotencyKey },
  });
  if (existing?.status === 'EXECUTED' || existing?.status === 'REVERTED') {
    return existing; // idempotente: mesmo efeito, nunca duplica
  }

  const [survivor, duplicate] = await Promise.all([
    db.contact.findFirst({ where: { id: survivorId, organizationId } }),
    db.contact.findFirst({ where: { id: duplicateId, organizationId } }),
  ]);
  if (!survivor || !duplicate) {
    throw new DedupExecutorError('NOT_FOUND', 'contact not found in tenant');
  }
  if (!existing) {
    const stale =
      new Date(survivor.updatedAt).toISOString() !== input.expectedUpdatedAt.survivor ||
      new Date(duplicate.updatedAt).toISOString() !== input.expectedUpdatedAt.duplicate;
    if (stale) {
      throw new DedupExecutorError('PLAN_STALE', 'contact changed since preview; re-preview');
    }
    if (duplicate.deletedAt) {
      throw new DedupExecutorError('ALREADY_DELETED', 'duplicate already deleted');
    }
  }

  // DecisionMaker entre empresas distintas bloqueia na 1b (FK composta).
  if (survivor.companyId !== duplicate.companyId) {
    const decisionMakers = await db.decisionMaker.findMany({
      where: { contactId: duplicateId, organizationId },
      select: { id: true },
    });
    if (decisionMakers.length > 0) {
      throw new DedupExecutorError(
        'CROSS_COMPANY_DECISION_MAKER',
        'duplicate has DecisionMaker in another company; blocked in slice 1b',
      );
    }
  }

  const plan = planContactMerge(
    { id: survivorId, organizationId, fields: snapshotOf(survivor) },
    { id: duplicateId, organizationId, fields: snapshotOf(duplicate) },
  );
  const survivorAfter: Record<string, string | null> = {};
  for (const field of plan.fields) survivorAfter[field.field] = field.value;
  const reasons = input.reasons ?? [];
  const absorbedExternalIds = duplicate.bitrixContactId ? [String(duplicate.bitrixContactId)] : [];

  const journal =
    existing ??
    (await db.dedupMergeJournal.create({
      data: {
        organizationId,
        entityType: 'CONTACT',
        survivorId,
        duplicateId,
        planHash: sha256Fingerprint([
          organizationId,
          `${survivorId}@${input.expectedUpdatedAt.survivor}`,
          `${duplicateId}@${input.expectedUpdatedAt.duplicate}`,
        ]),
        idempotencyKey: input.idempotencyKey,
        status: 'EXECUTING',
        currentStep: 'journal-created',
        actorId: input.actorId ?? null,
        tier: reasons.length > 0 ? tierForReasons(reasons) : null,
        reasons,
        conflicts: plan.conflicts,
        survivorBeforeEnc: encryptSnapshot(snapshotOf(survivor)),
        duplicateBeforeEnc: encryptSnapshot(snapshotOf(duplicate)),
        survivorAfterEnc: encryptSnapshot(survivorAfter),
        absorbedExternalIds,
      },
    }));

  try {
    // Intenção antes de mover: cada relação entra no journal primeiro.
    for (const relation of CONTACT_RELATIONS) {
      const where: DedupDb = { contactId: duplicateId };
      if (relation.hasOrganizationId) where.organizationId = organizationId;
      const rows = await db[relation.delegate].findMany({ where, select: { id: true } });
      for (const row of rows) {
        const already = await db.dedupMovedRelation.findFirst({
          where: { journalId: journal.id, relationType: relation.type, relationId: row.id },
        });
        if (!already) {
          await db.dedupMovedRelation.create({
            data: {
              organizationId,
              journalId: journal.id,
              relationType: relation.type,
              relationId: row.id,
              fromId: duplicateId,
              toId: survivorId,
            },
          });
        }
      }
      await db[relation.delegate].updateMany({
        where,
        data: { contactId: survivorId },
      });
      await db.dedupMovedRelation.updateMany({
        where: { journalId: journal.id, relationType: relation.type, movedAt: null },
        data: { movedAt: now },
      });
    }

    // Consentimento de IA: o mais restritivo vence (false > null > true).
    const consent =
      survivor.aiProcessingConsent === false || duplicate.aiProcessingConsent === false
        ? false
        : (survivor.aiProcessingConsent ?? duplicate.aiProcessingConsent ?? null);
    await db.contact.update({
      where: { id: survivorId },
      data: { ...survivorAfter, aiProcessingConsent: consent },
    });
    await db.contact.update({
      where: { id: duplicateId },
      data: {
        deletedAt: now,
        deletedBy: input.actorId ?? null,
        deleteReason: `dedup:${journal.id}`,
      },
    });

    for (const externalId of absorbedExternalIds) {
      const alias = await db.dedupExternalAlias.findFirst({
        where: { organizationId, entityType: 'CONTACT', source: 'bitrix', externalId },
      });
      if (alias) {
        await db.dedupExternalAlias.update({
          where: { id: alias.id },
          data: { survivorId, journalId: journal.id, active: true },
        });
      } else {
        await db.dedupExternalAlias.create({
          data: {
            organizationId,
            entityType: 'CONTACT',
            source: 'bitrix',
            externalId,
            survivorId,
            journalId: journal.id,
            active: true,
          },
        });
      }
    }

    return await db.dedupMergeJournal.update({
      where: { id: journal.id },
      data: {
        status: 'EXECUTED',
        currentStep: 'done',
        executedAt: now,
        revertExpiresAt: new Date(now.getTime() + REVERT_WINDOW_DAYS * 86_400_000),
        errorCode: null,
        errorMessage: null,
      },
    });
  } catch (error) {
    await db.dedupMergeJournal.update({
      where: { id: journal.id },
      data: {
        status: 'FAILED',
        errorCode: error instanceof DedupExecutorError ? error.code : 'EXECUTION_FAILED',
        errorMessage: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
      },
    });
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Reversão                                                            */
/* ------------------------------------------------------------------ */

export async function revertContactMerge(input: {
  organizationId: string;
  journalId: string;
  actorId?: string;
  db?: DedupDb;
  now?: Date;
}) {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();
  const journal = await db.dedupMergeJournal.findFirst({
    where: { id: input.journalId, organizationId: input.organizationId },
  });
  if (!journal) throw new DedupExecutorError('NOT_FOUND', 'journal not found in tenant');
  if (journal.status !== 'EXECUTED') {
    throw new DedupExecutorError('NOT_REVERTIBLE', `journal status ${journal.status}`);
  }
  if (journal.revertExpiresAt && now > new Date(journal.revertExpiresAt)) {
    throw new DedupExecutorError('REVERT_WINDOW_EXPIRED', 'revert window expired');
  }
  if (!journal.survivorBeforeEnc || !journal.duplicateBeforeEnc || !journal.survivorAfterEnc) {
    throw new DedupExecutorError('SNAPSHOT_PURGED', 'snapshot already purged');
  }

  const survivor = await db.contact.findFirst({
    where: { id: journal.survivorId, organizationId: input.organizationId },
  });
  if (!survivor) throw new DedupExecutorError('NOT_FOUND', 'survivor not found in tenant');
  const after = decryptSnapshot(journal.survivorAfterEnc);
  const current = snapshotOf(survivor);
  const changed = Object.keys(after).filter((f) => (current[f] ?? null) !== after[f]);
  if (changed.length > 0) {
    await db.dedupMergeJournal.update({
      where: { id: journal.id },
      data: { status: 'REVERT_CONFLICT', errorCode: 'REVERT_CONFLICT' },
    });
    return {
      status: 'REVERT_CONFLICT' as const,
      changedFields: changed.sort(),
      journalId: journal.id,
    };
  }

  const moved = await db.dedupMovedRelation.findMany({ where: { journalId: journal.id } });
  for (const relation of moved) {
    if (relation.organizationId !== input.organizationId) {
      throw new DedupExecutorError('CROSS_TENANT_RELATION', 'moved relation from another tenant');
    }
    const def = CONTACT_RELATIONS.find((r) => r.type === relation.relationType);
    if (!def) continue;
    const where: DedupDb = { id: relation.relationId, contactId: journal.survivorId };
    if (def.hasOrganizationId) where.organizationId = input.organizationId;
    await db[def.delegate].updateMany({ where, data: { contactId: journal.duplicateId } });
    await db.dedupMovedRelation.update({
      where: { id: relation.id },
      data: { revertedAt: now },
    });
  }

  await db.contact.update({
    where: { id: journal.survivorId },
    data: decryptSnapshot(journal.survivorBeforeEnc),
  });
  await db.contact.update({
    where: { id: journal.duplicateId },
    data: {
      ...decryptSnapshot(journal.duplicateBeforeEnc),
      deletedAt: null,
      deletedBy: null,
      deleteReason: null,
    },
  });
  await db.dedupExternalAlias.updateMany({
    where: { journalId: journal.id, organizationId: input.organizationId },
    data: { active: false },
  });
  const updated = await db.dedupMergeJournal.update({
    where: { id: journal.id },
    data: { status: 'REVERTED', revertedAt: now },
  });
  return { status: 'REVERTED' as const, journalId: updated.id };
}

/* ------------------------------------------------------------------ */
/* Ignore + expiração/expurgo (por tenant, sem bypass automático)      */
/* ------------------------------------------------------------------ */

export async function ignoreContactGroup(input: {
  organizationId: string;
  memberIds: string[];
  strongKeys: string[];
  actorId?: string;
  reason?: string;
  db?: DedupDb;
}) {
  const db = input.db ?? prisma;
  const memberIds = [...input.memberIds].sort();
  const strongKeys = [...input.strongKeys].sort();
  const fingerprint = sha256Fingerprint([input.organizationId, ...memberIds, ...strongKeys]);
  const existing = await db.dedupIgnore.findFirst({
    where: { organizationId: input.organizationId, entityType: 'CONTACT', fingerprint },
  });
  if (existing) return existing;
  return db.dedupIgnore.create({
    data: {
      organizationId: input.organizationId,
      entityType: 'CONTACT',
      fingerprint,
      memberIds,
      strongKeys,
      reason: input.reason ?? null,
      actorId: input.actorId ?? null,
    },
  });
}

/**
 * Expira journals vencidos do tenant e expurga snapshots (Dora/Olavo).
 * Escopado por tenant de propósito: job cross-tenant é script auditado,
 * nunca bypass automático (ressalva Nilo).
 */
export async function expireDedupJournals(input: {
  organizationId: string;
  db?: DedupDb;
  now?: Date;
}): Promise<{ expired: number }> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();
  const due = await db.dedupMergeJournal.findMany({
    where: {
      organizationId: input.organizationId,
      status: 'EXECUTED',
      revertExpiresAt: { lt: now },
    },
    select: { id: true },
  });
  for (const journal of due) {
    await db.dedupMergeJournal.update({
      where: { id: journal.id },
      data: {
        status: 'EXPIRED',
        survivorBeforeEnc: null,
        duplicateBeforeEnc: null,
        survivorAfterEnc: null,
        snapshotPurgedAt: now,
      },
    });
  }
  return { expired: due.length };
}
