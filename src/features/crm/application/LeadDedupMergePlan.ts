import { prisma } from '../../../lib/prisma.js';

/**
 * Planos puros de merge/unmerge de Lead + delegates de relação, extraídos de
 * `LeadDeduplicationService.ts` sem mudança de comportamento: o serviço cruzou
 * o limite duro de 1000 linhas do gate `check:hotspots` (ITEM-13) com o
 * unmerge do PR #1448, e a modularização é a correção — sem exceção/waiver em
 * HOTSPOT_EXCEPTIONS.md. A API pública segue re-exportada pelo serviço.
 */

export type LeadRecord = Record<string, unknown> & { id: string };

export interface LeadScalarConflict {
  field: string;
  duplicateId: string;
  survivorValue: unknown;
  duplicateValue: unknown;
}

export interface LeadScalarMergePlan {
  /** Dados para `prisma.lead.update` no sobrevivente (vazio = nada a preencher). */
  data: Record<string, unknown>;
  filledFields: string[];
  conflicts: LeadScalarConflict[];
}

/**
 * Campos escalares anuláveis preenchidos no sobrevivente quando vazios nele.
 * Fora de propósito: `bitrixLeadId`/`bitrixDealId` (unique por organização — a linha
 * soft-deletada continua ocupando o valor, preencher colidiria), `status`/`funnel`/
 * `currency` (não anuláveis com default — conflito vai para a trilha, sem sobrescrita),
 * `closedAt` (derivado da transição de status) e campos de sync Bitrix (estado do duplicado,
 * não do sobrevivente).
 */
const SCALAR_FILL_FIELDS = [
  'title',
  'source',
  'channel',
  'temperature',
  'score',
  'owner',
  'pic',
  'probability',
  'expectedCloseAt',
  'nextAction',
  'lastInteraction',
  'qualification',
  'companyId',
  'savedSearchId',
  'pipelineId',
  'pipelineStageId',
  'resumeDate',
  'cadenceStage',
  'lossReason',
  'dealPackage',
  'dealStatus',
  'relationshipLevel',
  'commissionPercent',
  'partnerBroker',
  'qualificationValidatedByAM',
  'contractSignedDate',
  'bitrixStageLabel',
] as const;

/** Campos nunca preenchidos/sobrescritos automaticamente; divergência vira conflito na trilha. */
const CONFLICT_ONLY_FIELDS = [
  'status',
  'funnel',
  'currency',
  'bitrixLeadId',
  'bitrixDealId',
] as const;

const SNAPSHOT_FIELDS = [
  ...SCALAR_FILL_FIELDS,
  ...CONFLICT_ONLY_FIELDS,
  'amount',
  'tags',
  'customFields',
  'contactId',
  'createdAt',
  'updatedAt',
] as const;

function isEmptyScalar(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

function normalizeForCompare(value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value;
}

function valuesDiffer(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalizeForCompare(a)) !== JSON.stringify(normalizeForCompare(b));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

export function snapshotLead(lead: LeadRecord): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { id: lead.id };
  for (const field of SNAPSHOT_FIELDS) {
    if (lead[field] !== undefined) snapshot[field] = lead[field];
  }
  return snapshot;
}

/**
 * Plano puro (sem banco) do merge escalar: preenche só vazios do sobrevivente a partir dos
 * duplicados na ordem recebida (maior `amount` primeiro), une tags, completa `customFields`
 * por chave ausente e registra conflitos sem sobrescrever. Exportado para teste unitário.
 */
export function planLeadScalarMerge(
  survivor: LeadRecord,
  duplicateLeads: LeadRecord[],
): LeadScalarMergePlan {
  const data: Record<string, unknown> = {};
  const filledFields: string[] = [];
  const conflicts: LeadScalarConflict[] = [];

  const fill = (field: string, value: unknown) => {
    data[field] = value;
    if (!filledFields.includes(field)) filledFields.push(field);
  };

  for (const field of SCALAR_FILL_FIELDS) {
    if (isEmptyScalar(survivor[field])) {
      const donor = duplicateLeads.find((dup) => !isEmptyScalar(dup[field]));
      if (donor) fill(field, donor[field]);
    } else {
      for (const dup of duplicateLeads) {
        if (!isEmptyScalar(dup[field]) && valuesDiffer(survivor[field], dup[field])) {
          conflicts.push({
            field,
            duplicateId: dup.id,
            survivorValue: survivor[field],
            duplicateValue: dup[field],
          });
        }
      }
    }
  }

  // amount: sobrevivente já é o de maior valor pela ordenação; só preenche vazio e somente
  // na mesma moeda — somar ou converter exige decisão de produto (plano da Jade).
  if (isEmptyScalar(survivor.amount)) {
    const donor = duplicateLeads.find((dup) => !isEmptyScalar(dup.amount));
    if (donor) {
      if (donor.currency === survivor.currency) {
        fill('amount', donor.amount);
      } else {
        conflicts.push({
          field: 'amount',
          duplicateId: donor.id,
          survivorValue: survivor.amount ?? null,
          duplicateValue: donor.amount,
        });
      }
    }
  }

  for (const field of CONFLICT_ONLY_FIELDS) {
    for (const dup of duplicateLeads) {
      if (!isEmptyScalar(dup[field]) && valuesDiffer(survivor[field], dup[field])) {
        conflicts.push({
          field,
          duplicateId: dup.id,
          survivorValue: survivor[field] ?? null,
          duplicateValue: dup[field],
        });
      }
    }
  }

  // tags: união preservando ordem (sobrevivente primeiro), sem duplicar.
  const survivorTags = Array.isArray(survivor.tags) ? (survivor.tags as unknown[]) : [];
  const mergedTags = [...survivorTags];
  for (const dup of duplicateLeads) {
    if (!Array.isArray(dup.tags)) continue;
    for (const tag of dup.tags as unknown[]) {
      if (!mergedTags.includes(tag)) mergedTags.push(tag);
    }
  }
  if (mergedTags.length > survivorTags.length) fill('tags', mergedTags);

  // customFields: completa chaves ausentes; chave presente com valor diferente é conflito.
  const survivorCustom = isPlainObject(survivor.customFields) ? survivor.customFields : {};
  const mergedCustom: Record<string, unknown> = { ...survivorCustom };
  let customChanged = false;
  for (const dup of duplicateLeads) {
    if (!isPlainObject(dup.customFields)) continue;
    for (const [key, value] of Object.entries(dup.customFields)) {
      if (!(key in mergedCustom) || isEmptyScalar(mergedCustom[key])) {
        if (!isEmptyScalar(value)) {
          mergedCustom[key] = value;
          customChanged = true;
        }
      } else if (!isEmptyScalar(value) && valuesDiffer(mergedCustom[key], value)) {
        conflicts.push({
          field: `customFields.${key}`,
          duplicateId: dup.id,
          survivorValue: mergedCustom[key],
          duplicateValue: value,
        });
      }
    }
  }
  if (customChanged) fill('customFields', mergedCustom);

  return { data, filledFields, conflicts };
}

/** Relações com leadId reatribuídas no merge (32) — compartilhado merge/unmerge. */
export type LeadRelationDelegate = {
  findMany: (args: unknown) => Promise<Array<{ id: string; leadId?: string | null }>>;
  updateMany: (args: unknown) => Promise<{ count: number }>;
};

export function leadRelationDelegates(): Record<string, LeadRelationDelegate> {
  return {
    note: prisma.note,
    timelineEvent: prisma.timelineEvent,
    activity: prisma.activity,
    attachment: prisma.attachment,
    leadStageHistory: prisma.leadStageHistory,
    leadFieldChange: prisma.leadFieldChange,
    crmDealItem: prisma.crmDealItem,
    crmCommercialDocument: prisma.crmCommercialDocument,
    callSuppression: prisma.callSuppression,
    whatsAppMessage: prisma.whatsAppMessage,
    conversationSignal: prisma.conversationSignal,
    copilotoConversation: prisma.copilotoConversation,
    copilotoDealHealthSnapshot: prisma.copilotoDealHealthSnapshot,
    bitrixSyncLog: prisma.bitrixSyncLog,
    voiceCallLog: prisma.voiceCallLog,
    optOutRecord: prisma.optOutRecord,
    prospect: prisma.prospect,
    mesaTratamentoTreatment: prisma.mesaTratamentoTreatment,
    cadenceRun: prisma.cadenceRun,
    emailMessage: prisma.emailMessage,
    cadenceCalendarEvent: prisma.cadenceCalendarEvent,
    dealClosureEvent: prisma.dealClosureEvent,
    agentMemory: prisma.agentMemory,
    multichannelCadenceEnrollment: prisma.multichannelCadenceEnrollment,
    externalCrmSyncLog: prisma.externalCrmSyncLog,
    birthub360CallResult: prisma.birthub360CallResult,
    callAttempt: prisma.callAttempt,
    leadTouchpoint: prisma.leadTouchpoint,
    publicLeadConsent: prisma.publicLeadConsent,
    flywheelApproachRecord: prisma.flywheelApproachRecord,
    rebalanceApproval: prisma.rebalanceApproval,
    flywheelFewShotExample: prisma.flywheelFewShotExample,
  } as unknown as Record<string, LeadRelationDelegate>;
}

/**
 * Note/TimelineEvent não têm organizationId próprio — escopo pelo pai
 * (`lead: { organizationId }`, FIX-LEADS-TENANT-5 da main). CallAttempt também
 * não tem organizationId (tenant via leadId/RLS) e fica sem escopo explícito.
 */
export const LEAD_DEDUP_PARENT_SCOPED_RELATIONS = new Set(['note', 'timelineEvent']);
export const LEAD_DEDUP_UNSCOPED_RELATIONS = new Set(['callAttempt']);

export interface LeadUnmergePlan {
  survivorId: string;
  duplicateIds: string[];
  /** relation -> duplicateId -> ids das linhas que voltam para aquele duplicado. */
  reassignedIds: Record<string, Record<string, string[]>>;
  reassignedIdsTruncated: boolean;
}

/**
 * FIX-CODIGO-7-20261215: lê a trilha LEAD_MERGE (details JSON do AuditLog) e monta o
 * plano de unmerge. Trilha antiga sem IDs por duplicado (formato plano da
 * FIX-CODIGO-5) ou sem o campo `reassignedIds` é rejeitada — sem saber de qual
 * duplicado cada linha veio, desfazer
 * seria chute. Trilha truncada também é rejeitada (reversão parcial silenciosa não).
 * A trilha é entrada não confiável (JSON persistido/sanitizado): forma, tipos e
 * coerência (sobrevivente fora dos duplicados, IDs por duplicado conhecido) são
 * validados antes de qualquer escrita.
 */
export function planLeadUnmerge(detailsJson: string | null | undefined): LeadUnmergePlan {
  if (!detailsJson) throw new Error('planLeadUnmerge: trilha sem details');
  let parsed: any;
  try {
    parsed = JSON.parse(detailsJson);
  } catch {
    throw new Error('planLeadUnmerge: details não é JSON válido');
  }
  const after = parsed?.afterState;
  if (
    !after ||
    typeof after.survivorId !== 'string' ||
    !after.survivorId ||
    !Array.isArray(after.duplicateIds) ||
    after.duplicateIds.length === 0 ||
    !after.duplicateIds.every((id: unknown) => typeof id === 'string' && id.length > 0) ||
    new Set(after.duplicateIds).size !== after.duplicateIds.length ||
    after.duplicateIds.includes(after.survivorId)
  ) {
    throw new Error('planLeadUnmerge: trilha LEAD_MERGE incompleta');
  }
  if (after.reassignedIdsTruncated) {
    throw new Error('planLeadUnmerge: trilha truncada (teto de IDs) — reversão manual');
  }
  // B1 (G4 #1445): ausência de `reassignedIds` NÃO é plano vazio válido. O merge
  // novo sempre grava o campo (mesmo `{}` sem linhas); trilha sem o campo é
  // antiga/adulterada/sanitizada e desfazer por ela restauraria duplicados
  // vazios, queimando a reversão (guarda anti-repetição). Rejeita sem escrever.
  if (!Object.hasOwn(after, 'reassignedIds')) {
    throw new Error('planLeadUnmerge: trilha antiga sem reassignedIds — reversão manual');
  }
  const reassignedIds = after.reassignedIds;
  if (typeof reassignedIds !== 'object' || reassignedIds === null || Array.isArray(reassignedIds)) {
    throw new Error('planLeadUnmerge: trilha LEAD_MERGE incompleta');
  }
  for (const [relation, byDuplicate] of Object.entries(reassignedIds)) {
    if (Array.isArray(byDuplicate) || typeof byDuplicate !== 'object' || byDuplicate === null) {
      throw new Error(
        `planLeadUnmerge: trilha antiga sem IDs por duplicado em ${relation} — reversão manual`,
      );
    }
    for (const [duplicateId, ids] of Object.entries(byDuplicate as Record<string, unknown>)) {
      if (
        !after.duplicateIds.includes(duplicateId) ||
        !Array.isArray(ids) ||
        !ids.every((id) => typeof id === 'string' && id.length > 0)
      ) {
        throw new Error(`planLeadUnmerge: trilha LEAD_MERGE incompleta em ${relation}`);
      }
    }
  }
  // B1 (G4 #1445), incoerência: contagens de reatribuição > 0 sem NENHUM ID
  // capturado é indistinguível de trilha com IDs removidos — e também cobre o
  // caso extremo da ressalva R2 (todas as linhas reatribuídas soft-deletadas,
  // contadas no updateMany mas fora do findMany de captura). Nos dois casos o
  // unmerge automático devolveria zero linhas e queimaria a reversão; falha
  // segura é rejeitar para reversão manual. Captura parcial (algum ID presente)
  // segue aceita — divergência parcial é a R2 declarada, não este bloqueio.
  const capturedIds = Object.values(reassignedIds as Record<string, Record<string, string[]>>)
    .flatMap((byDuplicate) => Object.values(byDuplicate))
    .reduce((total, ids) => total + ids.length, 0);
  const counts = after.reassignmentCounts;
  if (capturedIds === 0 && counts && typeof counts === 'object' && !Array.isArray(counts)) {
    const relationNames = new Set(Object.keys(leadRelationDelegates()));
    const countedReassignments = Object.entries(counts as Record<string, unknown>)
      .filter(([relation]) => relationNames.has(relation))
      .reduce(
        (total, [, count]) => total + (typeof count === 'number' && count > 0 ? count : 0),
        0,
      );
    if (countedReassignments > 0) {
      throw new Error(
        'planLeadUnmerge: trilha incoerente (reassignmentCounts > 0 sem reassignedIds) — reversão manual',
      );
    }
  }
  return {
    survivorId: after.survivorId,
    duplicateIds: after.duplicateIds,
    reassignedIds,
    reassignedIdsTruncated: false,
  };
}
