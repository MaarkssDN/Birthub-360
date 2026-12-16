import { requestContext } from '../../../lib/async-context.js';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { logger } from '../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';

/**
 * CRM-002 — ver histórico no git: este serviço usa o `prisma` estendido compartilhado
 * (`src/lib/prisma.ts`, com RLS/soft-delete/auditoria) dentro de
 * `requestContext.run({ tenantId: organizationId, userId, role }, ...)`, preservando o ator
 * da requisição (antes o contexto era substituído só pelo tenant e a trilha perdia quem
 * executou o merge). O soft-delete dos duplicados é o `deleteMany` interceptado pela
 * extensão — nunca remoção física.
 *
 * Merge completo de relações: reatribui TODAS as 32 relações que referenciam `leadId`
 * no schema (lista em `reassignments` abaixo, travada por teste que lê o schema) para o
 * sobrevivente antes do soft-delete. FIX-DEDUP-RESIDUO-20261215 (Jade 48, pós-Helena
 * 45604549): incluídas as 10 que faltavam — AgentMemory, MultichannelCadenceEnrollment,
 * ExternalCrmSyncLog, Birthub360CallResult, CallAttempt, LeadTouchpoint,
 * PublicLeadConsent, FlywheelApproachRecord, RebalanceApproval e
 * FlywheelFewShotExample. Conferido no schema: nenhuma das 32 tem `@@unique`/`@unique`
 * envolvendo `leadId` (os uniques existentes são por organização+chave externa e não
 * mudam com a troca de `leadId`), então o `updateMany` em lote nunca colide com linha do
 * sobrevivente. CallAttempt não tem `organizationId` (tenant via leadId/RLS, como
 * Note/TimelineEvent); AgentMemory/Birthub360CallResult têm organizationId anulável —
 * linhas legadas com organizationId nulo não são reatribuídas (invisíveis sob RLS).
 *
 * FIX-DEDUP-JADE-20261215 (achado ALTA da Jade 48, AUDIT-DEDUP-CRM-20261215) — três lacunas
 * corrigidas aqui, sem migration:
 * 1. ATOMICIDADE/ROLLBACK: cada grupo (contato) mescla dentro de UMA `runInTransaction`
 *    (`src/lib/prisma.ts` — unidade de trabalho sobre o client estendido: toda operação de
 *    model, inclusive a auditoria, roda na mesma transação/conexão com o tenant setado).
 *    Se qualquer reatribuição, o preenchimento escalar, o soft-delete ou a gravação da
 *    trilha falhar, o grupo inteiro sofre rollback — nunca sobra merge parcial de pé.
 *    Grupos anteriores já commitados permanecem (atomicidade por grupo) e rodar de novo é
 *    idempotente para os grupos restantes. O comentário antigo que vedava transação externa
 *    era anterior ao `runInTransaction` e não se aplica a ele.
 * 2. CAMPOS ESCALARES: antes só as FKs eram reatribuídas e título/dono/status/customFields
 *    etc. do duplicado sumiam em silêncio no soft-delete. Agora `planLeadScalarMerge`
 *    preenche no sobrevivente apenas campos VAZIOS a partir dos duplicados (nunca sobrescreve
 *    valor existente), une `tags`, completa chaves ausentes de `customFields` e só preenche
 *    `amount` vazio se a moeda for a mesma. Conflitos (ambos preenchidos e diferentes) NÃO são
 *    resolvidos automaticamente — são registrados na trilha para decisão humana. Regra de
 *    `amount` (máximo vs. soma) e merge de status/etapa seguem pendentes de decisão
 *    Marcelo/Ravi, conforme plano da Jade.
 * 3. AUDITORIA: cada merge grava, na MESMA transação, um `AuditLog` `LEAD_MERGE` via
 *    `AuditService` (que sanitiza PII e, dentro de transação, relança falha — sem trilha,
 *    sem merge) com ator, contato, sobrevivente, IDs duplicados, snapshot escalar dos
 *    duplicados e do sobrevivente antes/depois, campos preenchidos, conflitos e contagens
 *    reatribuídas por relação. Isso liga sobrevivente↔duplicados e permite reconstruir o
 *    merge; um unmerge automático completo ainda exige a tabela `MergeLog` com IDs por linha
 *    proposta pela Jade (migration — fora deste escopo, CRM não cria migration).
 *
 * FIX-CODIGO-2-20261215 (resíduo P1 pós-Helena 45604549 + Jade a5b9c2fb, sem duplicar
 * nenhum dos dois): (a) `deletedAt: null` explícito em groupBy/findMany de merge e preview
 * — lead soft-deletado nunca vira sobrevivente nem duplicado, sem depender só do filtro
 * implícito da extensão; (b) anti-TOCTOU/concorrência: dentro da transação do grupo, um
 * advisory lock transacional por organização serializa merges concorrentes da mesma org e
 * os leads do grupo são REVALIDADOS (mesmos IDs, mesma org/contato, todos vivos) com o
 * plano escalar recalculado sobre os dados frescos — grupo que mudou desde a leitura
 * inicial é pulado com log (idempotente na próxima rodada), nunca mesclado sobre dado
 * velho. Resíduo que segue: IDs confirmados preview→merge na API/UI, teto de lote,
 * MergeLog/unmerge e regra amount/status (decisões de produto/migration).
 *
 * FIX-CODIGO-3-20261215 (resíduo pós-pilha 45604549→a5b9c2fb→d29f3657, sem tocar a
 * ordenação RES-002/Mara-Cora): (a) IDs CONFIRMADOS preview→merge — quando o caller envia
 * `confirmedGroups` (o que o usuário viu e confirmou no preview), só esses grupos mesclam
 * e apenas se sobrevivente+conjunto de duplicados ainda forem EXATAMENTE os confirmados;
 * grupo que mudou, sumiu ou não foi confirmado nunca mescla nesta rodada (contado em
 * `groupsSkippedStale`). Sem `confirmedGroups`, comportamento anterior (todos os grupos).
 * `confirmedGroups: []` significa "nada confirmado" e não mescla nada. (b) TETO DE LOTE:
 * no máximo `maxGroups` grupos por rodada (default 100, clamp 1..500) com
 * `groupsRemaining` no retorno — retomada é chamar de novo (idempotente), sem segurar
 * uma requisição/transações em série sem limite sobre a base inteira do tenant.
 *
 * FIX-CODIGO-5-20261215: a trilha `LEAD_MERGE` registra também os IDs reatribuídos por
 * relação (teto de 5000 por merge, com flag de truncamento) para reconstrução/unmerge
 * manual enquanto não existe a tabela `MergeLog`.
 *
 * Callers: `POST /api/leads/dedup/preview` (dry-run) e `POST /api/leads/dedup/merge`,
 * em `src/features/crm/routes/leadDedup.routes.ts` — UI em `LeadDedupPanel.tsx`.
 */

type LeadRecord = Record<string, unknown> & { id: string };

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

function snapshotLead(lead: LeadRecord): Record<string, unknown> {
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

/** Grupo exatamente como exibido no preview e confirmado pelo usuário. */
export interface ConfirmedLeadMergeGroup {
  contactId: string;
  survivorId: string;
  duplicateIds: string[];
}

export interface LeadDeduplicationOptions {
  confirmedGroups?: ConfirmedLeadMergeGroup[];
  maxGroups?: number;
}

export interface LeadDeduplicationResult {
  merged: number;
  groupsProcessed: number;
  /** Grupos confirmados/relidos que mudaram ou sumiram e foram pulados sem mesclar. */
  groupsSkippedStale: number;
  /** Grupos elegíveis além do teto desta rodada — chamar de novo retoma (idempotente). */
  groupsRemaining: number;
}

export const LEAD_DEDUP_DEFAULT_MAX_GROUPS = 100;
const LEAD_DEDUP_HARD_MAX_GROUPS = 500;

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

/** Note/TimelineEvent/CallAttempt não têm organizationId próprio (tenant via leadId/RLS). */
export const LEAD_DEDUP_UNSCOPED_RELATIONS = new Set(['note', 'timelineEvent', 'callAttempt']);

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
 * FIX-CODIGO-5) é rejeitada — sem saber de qual duplicado cada linha veio, desfazer
 * seria chute. Trilha truncada também é rejeitada (reversão parcial silenciosa não).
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
  if (!after || typeof after.survivorId !== 'string' || !Array.isArray(after.duplicateIds)) {
    throw new Error('planLeadUnmerge: trilha LEAD_MERGE incompleta');
  }
  if (after.reassignedIdsTruncated) {
    throw new Error('planLeadUnmerge: trilha truncada (teto de IDs) — reversão manual');
  }
  const reassignedIds = after.reassignedIds ?? {};
  for (const [relation, byDuplicate] of Object.entries(reassignedIds)) {
    if (Array.isArray(byDuplicate) || typeof byDuplicate !== 'object' || byDuplicate === null) {
      throw new Error(
        `planLeadUnmerge: trilha antiga sem IDs por duplicado em ${relation} — reversão manual`,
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

export class LeadDeduplicationService {
  /**
   * Busca leads duplicados com o mesmo contato dentro de uma organização e os mescla,
   * preservando o lead de maior valor comercial. Cada grupo é atômico (ver doc da classe).
   */
  async deduplicateByEmail(
    organizationId: string,
    options: LeadDeduplicationOptions = {},
  ): Promise<LeadDeduplicationResult> {
    const confirmedByContact = options.confirmedGroups
      ? new Map(options.confirmedGroups.map((group) => [group.contactId, group]))
      : null;
    const maxGroups = Math.min(
      LEAD_DEDUP_HARD_MAX_GROUPS,
      Math.max(1, Math.floor(options.maxGroups ?? LEAD_DEDUP_DEFAULT_MAX_GROUPS)),
    );
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        try {
          if (confirmedByContact && confirmedByContact.size === 0) {
            return { merged: 0, groupsProcessed: 0, groupsSkippedStale: 0, groupsRemaining: 0 };
          }

          const allDuplicates = await prisma.lead.groupBy({
            by: ['contactId'],
            where: {
              organizationId,
              contactId: { not: null },
              deletedAt: null,
            },
            having: {
              contactId: {
                _count: {
                  gt: 1,
                },
              },
            },
          });

          const eligible = confirmedByContact
            ? allDuplicates.filter((dup) => dup.contactId && confirmedByContact.has(dup.contactId))
            : allDuplicates;
          // Confirmado no preview mas não existe mais como grupo duplicado: stale.
          let groupsSkippedStale = confirmedByContact
            ? [...confirmedByContact.keys()].filter(
                (contactId) => !allDuplicates.some((dup) => dup.contactId === contactId),
              ).length
            : 0;
          const duplicates = eligible.slice(0, maxGroups);
          const groupsRemaining = eligible.length - duplicates.length;
          let mergedCount = 0;
          let groupsProcessed = 0;

          for (const dup of duplicates) {
            if (!dup.contactId) continue;
            const contactId = dup.contactId;

            const leads = (await prisma.lead.findMany({
              where: { organizationId, contactId, deletedAt: null },
              orderBy: { amount: 'desc' }, // Mantém o lead com maior valor comercial
            })) as unknown as LeadRecord[];

            if (leads.length <= 1) continue;

            const [initialSurvivor, ...initialDuplicates] = leads;
            const duplicateIds = initialDuplicates.map((l) => l.id);

            const confirmed = confirmedByContact?.get(contactId);
            if (
              confirmed &&
              (confirmed.survivorId !== initialSurvivor.id ||
                confirmed.duplicateIds.length !== duplicateIds.length ||
                !confirmed.duplicateIds.every((id) => duplicateIds.includes(id)))
            ) {
              groupsSkippedStale += 1;
              logger.warn(
                { contactId, confirmed, survivorId: initialSurvivor.id, duplicateIds },
                'Lead dedup: grupo difere do confirmado no preview — pulado sem mesclar',
              );
              continue;
            }

            // Grupo atômico: reatribuições + preenchimento escalar + soft-delete + trilha
            // LEAD_MERGE commitam juntos ou sofrem rollback juntos. As operações usam o
            // `prisma` global de propósito: dentro de `runInTransaction` elas são roteadas
            // para a transação ativa (ver `src/lib/prisma.ts`).
            const mergeOutcome = await runInTransaction(
              async (tx) => {
                // Serializa merges concorrentes da mesma organização (lock transacional:
                // libera no commit/rollback). Sem ele, duas rodadas simultâneas liam o
                // mesmo grupo e a segunda mesclava sobre estado já alterado pela primeira.
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-dedup:${organizationId}`}))`;

                // Revalidação anti-TOCTOU sobre dado fresco, já sob o lock: mesmos IDs,
                // mesma org/contato, todos vivos. Divergiu (soft-delete, troca de contato
                // ou merge concorrente entre a leitura inicial e aqui) → pula o grupo.
                const freshLeads = (await prisma.lead.findMany({
                  where: {
                    id: { in: [initialSurvivor.id, ...duplicateIds] },
                    organizationId,
                    contactId,
                    deletedAt: null,
                  },
                })) as unknown as LeadRecord[];
                if (freshLeads.length !== leads.length) {
                  return null;
                }
                const freshById = new Map(freshLeads.map((lead) => [lead.id, lead]));
                const survivor = freshById.get(initialSurvivor.id) as LeadRecord;
                const duplicateLeads = duplicateIds.map((id) => freshById.get(id) as LeadRecord);
                const scalarPlan = planLeadScalarMerge(survivor, duplicateLeads);

                const counts: Record<string, number> = {};
                // Note/TimelineEvent/CallAttempt não têm organizationId próprio (tenant via
                // leadId/RLS); as demais relações filtram organizationId explicitamente.
                // FIX-CODIGO-5-20261215: além das contagens, a trilha LEAD_MERGE passa a
                // registrar os IDs das linhas reatribuídas por relação (teto total abaixo)
                // — é o que permite reconstruir/desfazer um merge sem a tabela MergeLog
                // (migration segue como solução definitiva). Linhas soft-deletadas de
                // models auditáveis não aparecem no findMany (filtro da extensão), mas
                // são reatribuídas pelo updateMany e entram na contagem.
                const MAX_REASSIGNED_IDS_IN_AUDIT = 5000;
                const delegates = leadRelationDelegates();
                const UNSCOPED_RELATIONS = LEAD_DEDUP_UNSCOPED_RELATIONS;
                // FIX-CODIGO-7: IDs agrupados por duplicado de origem — sem isso o
                // unmerge não sabe para qual lead cada linha volta.
                const reassignedIds: Record<string, Record<string, string[]>> = {};
                let reassignedIdsTotal = 0;
                let reassignedIdsTruncated = false;
                for (const [relation, delegate] of Object.entries(delegates)) {
                  const where = UNSCOPED_RELATIONS.has(relation)
                    ? { leadId: { in: duplicateIds } }
                    : { leadId: { in: duplicateIds }, organizationId };
                  if (!reassignedIdsTruncated) {
                    const remaining = MAX_REASSIGNED_IDS_IN_AUDIT - reassignedIdsTotal;
                    const rows = await delegate.findMany({
                      where,
                      select: { id: true, leadId: true },
                      take: remaining + 1,
                    });
                    if (rows.length > remaining) reassignedIdsTruncated = true;
                    const kept = rows.slice(0, remaining);
                    for (const row of kept) {
                      if (!row.leadId) continue;
                      if (!reassignedIds[relation]) reassignedIds[relation] = {};
                      if (!reassignedIds[relation][row.leadId]) {
                        reassignedIds[relation][row.leadId] = [];
                      }
                      reassignedIds[relation][row.leadId].push(row.id);
                    }
                    reassignedIdsTotal += kept.length;
                  }
                  const result = await delegate.updateMany({
                    where,
                    data: { leadId: survivor.id },
                  });
                  counts[relation] = result?.count ?? 0;
                }
                if (Object.keys(scalarPlan.data).length > 0) {
                  await prisma.lead.update({
                    where: { id: survivor.id },
                    data: scalarPlan.data,
                  });
                }

                // Soft-delete via extensão (deletedAt/deletedBy/deleteReason), nunca físico.
                await prisma.lead.deleteMany({
                  where: {
                    id: { in: duplicateIds },
                    organizationId,
                  },
                });

                // Trilha do merge na mesma transação: se ela falhar, o merge inteiro volta.
                await AuditService.log({
                  action: 'LEAD_MERGE',
                  entity: 'Lead',
                  entityId: survivor.id,
                  actorId: priorContext?.userId,
                  tenantId: organizationId,
                  beforeState: {
                    reason: 'lead_deduplication_by_contact',
                    contactId,
                    survivor: snapshotLead(survivor),
                    duplicates: duplicateLeads.map(snapshotLead),
                  },
                  afterState: {
                    survivorId: survivor.id,
                    duplicateIds,
                    filledFields: scalarPlan.filledFields,
                    conflicts: scalarPlan.conflicts as unknown as Record<string, unknown>[],
                    reassignmentCounts: counts,
                    reassignedIds,
                    reassignedIdsTruncated,
                  },
                });

                return { counts, scalarPlan, survivorId: survivor.id };
              },
              { organizationId },
            );

            if (!mergeOutcome) {
              groupsSkippedStale += 1;
              logger.warn(
                { contactId, survivorId: initialSurvivor.id, duplicateIds },
                'Lead dedup: grupo mudou desde a leitura inicial (TOCTOU) — pulado, será reavaliado na próxima rodada',
              );
              continue;
            }
            const { counts: reassignmentCounts, scalarPlan } = mergeOutcome;

            mergedCount += duplicateIds.length;
            groupsProcessed += 1;
            logger.info(
              {
                contactId,
                survivorId: initialSurvivor.id,
                duplicateIds,
                filledFields: scalarPlan.filledFields,
                conflictCount: scalarPlan.conflicts.length,
                reassignmentCounts,
              },
              `Deduplicated ${duplicateIds.length} leads for contact ${contactId} (survivor: ${initialSurvivor.id})`,
            );
          }

          return {
            merged: mergedCount,
            groupsProcessed,
            groupsSkippedStale,
            groupsRemaining,
          };
        } catch (error: any) {
          logger.error({ err: error, organizationId }, 'Falha na deduplicação de leads');
          throw error;
        }
      },
    );
  }

  /**
   * FIX-CODIGO-7-20261215: desfaz um merge a partir da trilha LEAD_MERGE, na mesma
   * transação e sob o mesmo advisory lock do merge. Guardas (qualquer uma aborta sem
   * escrever): trilha existe no tenant e é LEAD_MERGE; nenhum LEAD_UNMERGE anterior
   * para a mesma trilha; sobrevivente vivo; todos os duplicados ainda soft-deletados;
   * trilha não truncada e com IDs por duplicado (planLeadUnmerge). Linhas que já não
   * apontam para o sobrevivente (movidas depois do merge) não são tocadas. Escalares
   * preenchidos no sobrevivente NÃO são revertidos automaticamente (podem ter sido
   * editados depois) — ficam declarados na trilha LEAD_UNMERGE para revisão manual.
   */
  async executeLeadUnmerge(
    organizationId: string,
    mergeAuditLogId: string,
  ): Promise<{
    survivorId: string;
    restoredDuplicateIds: string[];
    reassignmentCounts: Record<string, number>;
  }> {
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        const mergeLog = await prisma.auditLog.findFirst({
          where: {
            id: mergeAuditLogId,
            tenantId: organizationId,
            action: 'LEAD_MERGE',
            entity: 'Lead',
          },
          select: { id: true, details: true },
        });
        if (!mergeLog) {
          throw new Error(
            `executeLeadUnmerge: trilha LEAD_MERGE ${mergeAuditLogId} não encontrada`,
          );
        }
        const plan = planLeadUnmerge(mergeLog.details);

        return runInTransaction(
          async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-dedup:${organizationId}`}))`;

            const priorUnmerge = await prisma.auditLog.findFirst({
              where: {
                tenantId: organizationId,
                action: 'LEAD_UNMERGE',
                entity: 'Lead',
                details: { contains: mergeAuditLogId },
              },
              select: { id: true },
            });
            if (priorUnmerge) {
              throw new Error('executeLeadUnmerge: merge já desfeito');
            }

            const leads = await prisma.lead.findMany({
              where: { id: { in: [plan.survivorId, ...plan.duplicateIds] }, organizationId },
              select: { id: true, deletedAt: true },
            });
            const byId = new Map(leads.map((lead) => [lead.id, lead]));
            if (!byId.get(plan.survivorId) || byId.get(plan.survivorId)?.deletedAt) {
              throw new Error('executeLeadUnmerge: sobrevivente ausente ou deletado');
            }
            for (const duplicateId of plan.duplicateIds) {
              const duplicate = byId.get(duplicateId);
              if (!duplicate?.deletedAt) {
                throw new Error(
                  `executeLeadUnmerge: duplicado ${duplicateId} ausente ou já restaurado`,
                );
              }
            }

            const counts: Record<string, number> = {};
            const delegates = leadRelationDelegates();
            for (const [relation, byDuplicate] of Object.entries(plan.reassignedIds)) {
              const delegate = delegates[relation];
              if (!delegate) continue;
              let relationCount = 0;
              for (const [duplicateId, ids] of Object.entries(byDuplicate)) {
                if (ids.length === 0) continue;
                const where = LEAD_DEDUP_UNSCOPED_RELATIONS.has(relation)
                  ? { id: { in: ids }, leadId: plan.survivorId }
                  : { id: { in: ids }, leadId: plan.survivorId, organizationId };
                const result = await delegate.updateMany({
                  where,
                  data: { leadId: duplicateId },
                });
                relationCount += result?.count ?? 0;
              }
              counts[relation] = relationCount;
            }

            await prisma.lead.updateMany({
              where: { id: { in: plan.duplicateIds }, organizationId },
              data: { deletedAt: null, deletedBy: null, deleteReason: null },
            });

            await AuditService.log({
              action: 'LEAD_UNMERGE',
              entity: 'Lead',
              entityId: plan.survivorId,
              actorId: priorContext?.userId,
              tenantId: organizationId,
              beforeState: { mergeAuditLogId },
              afterState: {
                mergeAuditLogId,
                survivorId: plan.survivorId,
                restoredDuplicateIds: plan.duplicateIds,
                reassignmentCounts: counts,
                scalarReverted: false,
              },
            });

            return {
              survivorId: plan.survivorId,
              restoredDuplicateIds: plan.duplicateIds,
              reassignmentCounts: counts,
            };
          },
          { organizationId },
        );
      },
    );
  }

  /**
   * Mesmo agrupamento de `deduplicateByEmail`, só leitura — nenhum dado é alterado. Usado pela UI
   * (`LeadDedupPanel.tsx`) para mostrar os grupos e o sobrevivente calculado ANTES de o usuário
   * confirmar o merge de verdade (`POST /api/leads/dedup/merge`).
   */
  async previewDuplicates(
    organizationId: string,
    options: { maxGroups?: number } = {},
  ): Promise<{
    /** Total de grupos duplicados encontrados (antes do teto de exibição). */
    totalGroups: number;
    /** Grupos além do teto — mesclar os exibidos e recarregar mostra os próximos. */
    groupsRemaining: number;
    groups: Array<{
      contactId: string;
      survivorId: string;
      duplicateIds: string[];
      leads: Array<{
        id: string;
        title: string | null;
        amount: number | null;
        currency: string;
        status: string;
        createdAt: Date;
      }>;
    }>;
  }> {
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        const duplicates = await prisma.lead.groupBy({
          by: ['contactId'],
          where: { organizationId, contactId: { not: null }, deletedAt: null },
          having: { contactId: { _count: { gt: 1 } } },
        });

        // FIX-CODIGO-9-20261215: teto de exibição do preview (default 100, clamp
        // 1..500, mesmo teto do merge). Sem ele, base muito suja devolvia payload e
        // N consultas proporcionais a TODOS os grupos de uma vez; o merge confirmado
        // só processa os exibidos de qualquer forma.
        const maxGroups = Math.min(
          LEAD_DEDUP_HARD_MAX_GROUPS,
          Math.max(1, Math.floor(options.maxGroups ?? LEAD_DEDUP_DEFAULT_MAX_GROUPS)),
        );
        const totalGroups = duplicates.length;
        const groups = [];
        for (const dup of duplicates.slice(0, maxGroups)) {
          if (!dup.contactId) continue;
          const leads = await prisma.lead.findMany({
            where: { organizationId, contactId: dup.contactId, deletedAt: null },
            orderBy: { amount: 'desc' },
            select: {
              id: true,
              title: true,
              amount: true,
              currency: true,
              status: true,
              createdAt: true,
            },
          });
          if (leads.length <= 1) continue;
          const [survivor, ...duplicateLeads] = leads;
          groups.push({
            contactId: dup.contactId,
            survivorId: survivor.id,
            duplicateIds: duplicateLeads.map((l) => l.id),
            leads,
          });
        }
        return { groups, totalGroups, groupsRemaining: totalGroups - groups.length };
      },
    );
  }
}
