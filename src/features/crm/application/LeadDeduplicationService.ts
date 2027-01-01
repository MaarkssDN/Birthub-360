import { requestContext } from '../../../lib/async-context.js';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { logger } from '../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { cleanDedupCopyText, cleanDedupOrganizationId } from '../deduplication/dedup.service.js';

/**
 * FIX-DEDUP-40: a chave de agrupamento (`Lead.contactId` legado/importado) também pode vir
 * com artefato de cópia. Agrupar pela grafia crua no banco tinha dois efeitos destrutivos:
 * (1) leads sem relação nenhuma, todos com `contactId` só-invisível/vazio, formavam um grupo
 * "duplicado" e eram mesclados/soft-deletados como se fossem o mesmo contato; (2) o mesmo
 * contato gravado na variante fullwidth e na forma limpa caía em grupos separados (cada um
 * com 1 lead, filtrado pelo `having > 1` cru), então a duplicata real nunca era mesclada.
 * Sem `having` cru: busca os `contactId` distintos com contagem, agrupa pela forma limpa
 * (NFKC + invisível removido), descarta chave só-invisível/vazia e só mantém grupo cuja
 * soma das grafias passa de 1. A busca dos leads usa as grafias cruas (`in`), porque é
 * assim que as linhas estão gravadas; o `contactId` reportado sai na forma limpa.
 */
interface DuplicateContactGroup {
  contactId: string;
  rawContactIds: string[];
}

async function duplicateContactGroups(organizationId: string): Promise<DuplicateContactGroup[]> {
  const rows = await prisma.lead.groupBy({
    by: ['contactId'],
    // FIX-CODIGO-2-20261215 (PR #1171): lead soft-deletado nunca agrupa nem vira
    // sobrevivente/duplicado, sem depender só do filtro implícito da extensão.
    where: { organizationId, contactId: { not: null }, deletedAt: null },
    _count: { _all: true },
  });

  const byCleanContactId = new Map<
    string,
    { rawContactIds: string[]; total: number; unknownCount: boolean }
  >();
  for (const row of rows) {
    if (!row.contactId) continue;
    const contactId = cleanDedupCopyText(row.contactId);
    if (!contactId) continue;
    const entry = byCleanContactId.get(contactId) ?? {
      rawContactIds: [],
      total: 0,
      unknownCount: false,
    };
    if (!entry.rawContactIds.includes(row.contactId)) entry.rawContactIds.push(row.contactId);
    const count = row._count?._all;
    if (typeof count === 'number') entry.total += count;
    else entry.unknownCount = true;
    byCleanContactId.set(contactId, entry);
  }

  return [...byCleanContactId.entries()]
    .filter(([, entry]) => entry.unknownCount || entry.total > 1)
    .map(([contactId, entry]) => ({ contactId, rawContactIds: entry.rawContactIds }));
}

/**
 * FIX-DEDUP-46: o sobrevivente era só o primeiro do `orderBy: { amount: 'desc' }`
 * cru. No Postgres, DESC põe NULL primeiro — lead sem valor comercial sobrevivia
 * ao de maior valor e o valioso era soft-deletado; empate de valor não tinha
 * desempate, então preview e merge podiam escolher sobreviventes diferentes.
 * Critério único e determinístico, o mesmo no preview e no merge: maior valor
 * (null/NaN/só-invisível = sem valor, por último; valor textual legado em
 * variante fullwidth/invisível conta pelo número limpo), desempate pelo mais
 * antigo (`createdAt` em variante casa; inválido vale como o mais novo) e, no
 * empate total, pelo id na forma limpa.
 */
function survivorAmount(value: unknown): number {
  const amount =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && cleanDedupCopyText(value)
        ? Number(cleanDedupCopyText(value))
        : Number.NaN;
  return Number.isFinite(amount) ? amount : Number.NEGATIVE_INFINITY;
}

function survivorCreatedAtTime(value: unknown): number {
  const time =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value
        : typeof value === 'string'
          ? Date.parse(cleanDedupCopyText(value))
          : Number.NaN;
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

export function sortLeadsBySurvivorCriteria<
  T extends { id: string; amount?: unknown; createdAt?: unknown },
>(leads: T[]): T[] {
  return [...leads].sort((a, b) => {
    const aAmount = survivorAmount(a.amount);
    const bAmount = survivorAmount(b.amount);
    if (aAmount !== bAmount) return aAmount > bAmount ? -1 : 1;
    const aTime = survivorCreatedAtTime(a.createdAt);
    const bTime = survivorCreatedAtTime(b.createdAt);
    if (aTime !== bTime) return aTime < bTime ? -1 : 1;
    const aId = cleanDedupCopyText(a.id);
    const bId = cleanDedupCopyText(b.id);
    return aId < bId ? -1 : aId > bId ? 1 : 0;
  });
}

/**
 * CRM-002 (auditoria de débito técnico, `docs/audits/repository-debt-audit/agents/CRM.md`) —
 * este serviço usa o `prisma` estendido compartilhado (`src/lib/prisma.ts`, com
 * RLS/soft-delete/auditoria) dentro de
 * `requestContext.run({ tenantId: organizationId, userId, role }, ...)`, preservando o ator
 * da requisição para a trilha (o contexto antigo era substituído só pelo tenant e a
 * auditoria perdia quem executou o merge). Nunca um `new PrismaClient()` cru: ele não seta
 * `app.current_tenant_id`, exigido pela policy `FORCE ROW LEVEL SECURITY` de
 * `Lead`/`Activity`/`Note`/`TimelineEvent`. O soft-delete dos duplicados é o `deleteMany`
 * interceptado pela extensão (deletedAt/deletedBy/deleteReason + AuditLog) — nunca remoção
 * física nem hard cascade sobre Note/Activity/TimelineEvent.
 *
 * Merge completo de relações: reatribui TODAS as 32 relações que referenciam `leadId`
 * no schema (lista em `leadRelationDelegates`, travada por teste que lê o schema) para o
 * sobrevivente antes do soft-delete — as 22 históricas mais as 10 do
 * FIX-DEDUP-RESIDUO-20261215 (AgentMemory, MultichannelCadenceEnrollment, ExternalCrmSyncLog,
 * Birthub360CallResult, CallAttempt, LeadTouchpoint, PublicLeadConsent,
 * FlywheelApproachRecord, RebalanceApproval e FlywheelFewShotExample). Nenhuma das 32 tem
 * `@@unique`/`@unique` envolvendo `leadId` (travado pelo mesmo teste), então o
 * `updateMany` em lote nunca colide com linha do sobrevivente. Escopo de tenant por
 * relação: Note/TimelineEvent não têm `organizationId` próprio e são escopadas pelo pai
 * (`lead: { organizationId }`, FIX-LEADS-TENANT-5); CallAttempt também não tem
 * `organizationId` (tenant via leadId/RLS); as demais filtram `organizationId`
 * explicitamente. AgentMemory/Birthub360CallResult têm organizationId anulável — linhas
 * legadas com organizationId nulo não são reatribuídas (invisíveis sob RLS).
 *
 * Delta do PR #1171 (Helena, FIX-CODIGO e FIX-DEDUP-JADE-20261215) portado sobre a main:
 * 1. ATOMICIDADE/ROLLBACK: cada grupo (contato) mescla dentro de UMA `runInTransaction`
 *    (mesmo padrão já vigente no merge de Company) — reatribuições, preenchimento escalar,
 *    soft-delete e trilha `LEAD_MERGE` commitam juntos ou sofrem rollback juntos. Grupos
 *    anteriores já commitados permanecem (atomicidade por grupo) e rodar de novo é
 *    idempotente para os restantes. A descoberta segue em lote por chunk de 500 grupos
 *    (R2 da main); a transação é por grupo, dentro do chunk.
 * 2. ANTI-TOCTOU: dentro da transação, um advisory lock transacional por organização
 *    serializa merges/unmerges concorrentes da mesma org e os leads do grupo são
 *    REVALIDADOS sobre dado fresco (mesmos IDs, mesma org, todos vivos, `contactId` na
 *    forma limpa igual ao do grupo) com o plano escalar recalculado sobre os dados
 *    frescos — grupo que mudou desde a descoberta é pulado com log
 *    (`groupsSkippedStale`), nunca mesclado sobre dado velho.
 * 3. CAMPOS ESCALARES: `planLeadScalarMerge` preenche no sobrevivente apenas campos
 *    VAZIOS a partir dos duplicados (nunca sobrescreve valor existente), une `tags`,
 *    completa chaves ausentes de `customFields` e só preenche `amount` vazio se a moeda
 *    for a mesma. Conflitos (ambos preenchidos e diferentes) não são resolvidos
 *    automaticamente — vão para a trilha, para decisão humana. Regra de `amount`
 *    (máximo vs. soma) e merge de status/etapa seguem pendentes de decisão de produto.
 * 4. AUDITORIA/UNMERGE: cada merge grava, na MESMA transação, um `AuditLog` `LEAD_MERGE`
 *    via `AuditService` (sanitiza PII; dentro de transação, falha relança — sem trilha,
 *    sem merge) com ator, contato, sobrevivente, duplicados, snapshot escalar
 *    antes/depois, campos preenchidos, conflitos, contagens e os IDs reatribuídos POR
 *    DUPLICADO de origem (teto total de 5000 IDs por merge, com flag
 *    `reassignedIdsTruncated`). É essa trilha que `planLeadUnmerge`/`executeLeadUnmerge`
 *    consomem para desfazer o merge sem a tabela `MergeLog` (migration segue como
 *    solução definitiva, fora deste escopo). Linhas soft-deletadas de models auditáveis
 *    não aparecem no `findMany` de IDs (filtro da extensão), mas são reatribuídas pelo
 *    `updateMany` e entram na contagem — o unmerge não as devolve (limite declarado).
 * 5. IDs CONFIRMADOS preview→merge: com `confirmedGroups` (o que o usuário viu e
 *    confirmou no preview), só esses grupos mesclam e apenas se sobrevivente+conjunto de
 *    duplicados ainda forem EXATAMENTE os confirmados; grupo que mudou, sumiu ou não foi
 *    confirmado nunca mescla nesta rodada (`groupsSkippedStale`). Sem `confirmedGroups`,
 *    comportamento da main (todos os grupos). `confirmedGroups: []` = nada confirmado,
 *    não mescla nada nem consulta.
 * 6. TETO DE LOTE/PREVIEW apenas quando pedido: `maxGroups` (clamp 1..500) limita os
 *    grupos processados/exibidos na rodada e o retorno reporta `groupsRemaining` para
 *    retomada idempotente. Sem `maxGroups`, vale o contrato atual da main — descoberta
 *    em chunks de 500 e preview com todos os grupos (o teto default de 100 do PR não foi
 *    portado: regrediria o contrato R2/paginação é decisão do dono).
 *
 * Callers: `POST /api/leads/dedup/preview` (dry-run), `POST /api/leads/dedup/merge` e
 * `POST /api/leads/dedup/unmerge`, em `src/features/crm/routes/leadDedup.routes.ts` —
 * UI em `LeadDedupPanel.tsx`.
 */
/**
 * Agrupa as linhas de UMA query em lote pelos contactIds duplicados,
 * preservando a ordem dos grupos do `groupBy` e, dentro de cada grupo, a
 * ordem recebida (`amount desc` — sobrevivente primeiro). Cora 16 (P1-2):
 * a descoberta era 1 `findMany` POR GRUPO (G grupos = G queries + groupBy);
 * agora é groupBy + 1 findMany com `contactId IN (...)` e select enxuto.
 * Os `updateMany` por grupo no merge seguem sequenciais dentro da transação
 * do grupo (atomicidade por grupo — ver doc da classe).
 */
/**
 * R2 do G4 (Silas, cf897175): teto de memória da descoberta em lote.
 * Chunk de 500 grupos (contactIds) por query; no merge, o chunk é
 * processado inteiro antes de buscar o próximo — memória O(linhas do
 * chunk), não O(duplicados da org). Medição sintética: lote sem teto com
 * 100 mil linhas ≈44 MB (merge) / 63 MB (preview); chunk típico
 * (2 leads/grupo) ≈1.000 linhas ≈0,5 MB. Limites declarados: um único
 * contactId com dezenas de milhares de leads é indivisível sem mudar a
 * semântica do sobrevivente; o preview retorna todos os grupos por
 * contrato da API (paginar é decisão do dono, Jade 48).
 */
const DEDUP_DISCOVERY_CHUNK_GROUPS = 500;

function chunkDuplicateGroups(groups: DuplicateContactGroup[]): DuplicateContactGroup[][] {
  const chunks: DuplicateContactGroup[][] = [];
  for (let i = 0; i < groups.length; i += DEDUP_DISCOVERY_CHUNK_GROUPS) {
    chunks.push(groups.slice(i, i + DEDUP_DISCOVERY_CHUNK_GROUPS));
  }
  return chunks;
}

function groupLeadsByContactId<T extends { contactId?: string | null }>(
  rows: T[],
  chunk: DuplicateContactGroup[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>(chunk.map((g) => [g.contactId, []]));
  const singleGroupKey = chunk.length === 1 ? chunk[0].contactId : null;
  for (const row of rows) {
    if (row.contactId) {
      const cleanId = cleanDedupCopyText(row.contactId);
      groups.get(cleanId)?.push(row);
    } else if (singleGroupKey) {
      groups.get(singleGroupKey)?.push(row);
    }
  }
  return groups;
}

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
  /** Teto de grupos desta rodada (clamp 1..500). Ausente = todos (contrato da main). */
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

export const LEAD_DEDUP_HARD_MAX_GROUPS = 500;

function clampMaxGroups(maxGroups: number | undefined): number | undefined {
  if (maxGroups === undefined) return undefined;
  return Math.min(LEAD_DEDUP_HARD_MAX_GROUPS, Math.max(1, Math.floor(maxGroups)));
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

function relationWhere(
  relation: string,
  organizationId: string,
  leadWhere: Record<string, unknown>,
): Record<string, unknown> {
  if (LEAD_DEDUP_PARENT_SCOPED_RELATIONS.has(relation)) {
    return { ...leadWhere, lead: { organizationId } };
  }
  if (LEAD_DEDUP_UNSCOPED_RELATIONS.has(relation)) return { ...leadWhere };
  return { ...leadWhere, organizationId };
}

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

export class LeadDeduplicationService {
  /**
   * Busca leads duplicados com o mesmo contato dentro de uma organização e os mescla,
   * preservando o lead de maior valor comercial. Cada grupo é atômico (ver doc da classe).
   */
  async deduplicateByEmail(
    rawOrganizationId: string,
    options: LeadDeduplicationOptions = {},
  ): Promise<LeadDeduplicationResult> {
    const organizationId = cleanDedupOrganizationId(rawOrganizationId);
    const confirmedByContact = options.confirmedGroups
      ? new Map(options.confirmedGroups.map((group) => [group.contactId, group]))
      : null;
    const maxGroups = clampMaxGroups(options.maxGroups);
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        try {
          if (confirmedByContact && confirmedByContact.size === 0) {
            return { merged: 0, groupsProcessed: 0, groupsSkippedStale: 0, groupsRemaining: 0 };
          }

          // Agrupamentos de contactId (forma limpa) com mais de 1 lead — FIX-DEDUP-40.
          const allDuplicates = await duplicateContactGroups(organizationId);

          const eligible = confirmedByContact
            ? allDuplicates.filter((dup) => confirmedByContact.has(dup.contactId))
            : allDuplicates;
          // Confirmado no preview mas não existe mais como grupo duplicado: stale.
          let groupsSkippedStale = confirmedByContact
            ? [...confirmedByContact.keys()].filter(
                (contactId) => !allDuplicates.some((dup) => dup.contactId === contactId),
              ).length
            : 0;
          const duplicates = maxGroups === undefined ? eligible : eligible.slice(0, maxGroups);
          const groupsRemaining = eligible.length - duplicates.length;
          let mergedCount = 0;
          let groupsProcessed = 0;

          // Descoberta em lote por chunk (R2) combinada com FIX-DEDUP-40 (rawContactIds)
          // e FIX-DEDUP-46 (sortLeadsBySurvivorCriteria em memória).
          for (const chunk of chunkDuplicateGroups(duplicates)) {
            const rawContactIds = chunk.flatMap((g) => g.rawContactIds);
            const duplicateRows = await prisma.lead.findMany({
              where: {
                organizationId,
                contactId: { in: rawContactIds },
                deletedAt: null,
              },
              select: { id: true, contactId: true, amount: true, createdAt: true },
              orderBy: { amount: 'desc' },
            });
            const leadsByContact = groupLeadsByContactId(duplicateRows, chunk);

            for (const dup of chunk) {
              const contactId = dup.contactId;
              const leads = sortLeadsBySurvivorCriteria(leadsByContact.get(contactId) ?? []);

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
                  // Serializa merges/unmerges concorrentes da mesma organização (lock
                  // transacional: libera no commit/rollback). Sem ele, duas rodadas
                  // simultâneas liam o mesmo grupo e a segunda mesclava sobre estado já
                  // alterado pela primeira.
                  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-dedup:${organizationId}`}))`;

                  // Revalidação anti-TOCTOU sobre dado fresco, já sob o lock: mesmos IDs,
                  // mesma org, todos vivos e ainda no mesmo contato (forma limpa — a
                  // grafia crua gravada pode ser variante). Divergiu (soft-delete, troca
                  // de contato ou merge concorrente entre a descoberta e aqui) → pula o
                  // grupo. Linha inteira (sem select): o plano escalar e o snapshot
                  // precisam dos campos escalares frescos.
                  const freshLeads = (await prisma.lead.findMany({
                    where: {
                      id: { in: [initialSurvivor.id, ...duplicateIds] },
                      organizationId,
                      deletedAt: null,
                    },
                  })) as unknown as LeadRecord[];
                  if (
                    freshLeads.length !== leads.length ||
                    freshLeads.some(
                      (lead) =>
                        typeof lead.contactId !== 'string' ||
                        cleanDedupCopyText(lead.contactId) !== contactId,
                    )
                  ) {
                    return null;
                  }
                  const freshById = new Map(freshLeads.map((lead) => [lead.id, lead]));
                  const survivor = freshById.get(initialSurvivor.id) as LeadRecord;
                  const duplicateLeads = duplicateIds.map((id) => freshById.get(id) as LeadRecord);
                  const scalarPlan = planLeadScalarMerge(survivor, duplicateLeads);

                  const counts: Record<string, number> = {};
                  // FIX-CODIGO-5/7: além das contagens, a trilha LEAD_MERGE registra os
                  // IDs das linhas reatribuídas por relação E por duplicado de origem
                  // (teto total abaixo) — é o que permite o unmerge sem a tabela
                  // MergeLog. Linhas soft-deletadas de models auditáveis não aparecem no
                  // findMany (filtro da extensão), mas são reatribuídas pelo updateMany e
                  // entram na contagem.
                  const MAX_REASSIGNED_IDS_IN_AUDIT = 5000;
                  const delegates = leadRelationDelegates();
                  const reassignedIds: Record<string, Record<string, string[]>> = {};
                  let reassignedIdsTotal = 0;
                  let reassignedIdsTruncated = false;
                  for (const [relation, delegate] of Object.entries(delegates)) {
                    const where = relationWhere(relation, organizationId, {
                      leadId: { in: duplicateIds },
                    });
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
                  'Lead dedup: grupo mudou desde a descoberta (TOCTOU) — pulado, será reavaliado na próxima rodada',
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
   * trilha não truncada e com IDs por duplicado (planLeadUnmerge); toda relação da
   * trilha conhecida desta versão (relação desconhecida aborta — reversão parcial
   * silenciosa não). Linhas que já não apontam para o sobrevivente (movidas depois do
   * merge) não são tocadas. Escalares preenchidos no sobrevivente NÃO são revertidos
   * automaticamente (podem ter sido editados depois) — ficam declarados na trilha
   * LEAD_UNMERGE para revisão manual.
   */
  async executeLeadUnmerge(
    rawOrganizationId: string,
    rawMergeAuditLogId: string,
  ): Promise<{
    survivorId: string;
    restoredDuplicateIds: string[];
    reassignmentCounts: Record<string, number>;
  }> {
    const organizationId = cleanDedupOrganizationId(rawOrganizationId);
    const mergeAuditLogId = cleanDedupCopyText(rawMergeAuditLogId ?? '');
    if (!mergeAuditLogId) {
      throw new Error('executeLeadUnmerge: mergeAuditLogId é obrigatório');
    }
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
        const delegates = leadRelationDelegates();
        for (const relation of Object.keys(plan.reassignedIds)) {
          if (!delegates[relation]) {
            throw new Error(
              `executeLeadUnmerge: relação desconhecida na trilha (${relation}) — reversão manual`,
            );
          }
        }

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

            // deletedAt explícito nos dois lados: não depende de como a extensão
            // trata findMany sem deletedAt sobre linhas soft-deletadas.
            const survivors = await prisma.lead.findMany({
              where: { id: plan.survivorId, organizationId, deletedAt: null },
              select: { id: true, deletedAt: true },
            });
            const deletedDuplicates = await prisma.lead.findMany({
              where: {
                id: { in: plan.duplicateIds },
                organizationId,
                deletedAt: { not: null },
              },
              select: { id: true, deletedAt: true },
            });
            if (survivors.length !== 1) {
              throw new Error('executeLeadUnmerge: sobrevivente ausente ou deletado');
            }
            if (deletedDuplicates.length !== plan.duplicateIds.length) {
              const found = new Set(deletedDuplicates.map((lead) => lead.id));
              const missing = plan.duplicateIds.find((id) => !found.has(id));
              throw new Error(`executeLeadUnmerge: duplicado ${missing} ausente ou já restaurado`);
            }

            const counts: Record<string, number> = {};
            for (const [relation, byDuplicate] of Object.entries(plan.reassignedIds)) {
              const delegate = delegates[relation];
              let relationCount = 0;
              for (const [duplicateId, ids] of Object.entries(byDuplicate)) {
                if (ids.length === 0) continue;
                const where = relationWhere(relation, organizationId, {
                  id: { in: ids },
                  leadId: plan.survivorId,
                });
                const result = await delegate.updateMany({
                  where,
                  data: { leadId: duplicateId },
                });
                relationCount += result?.count ?? 0;
              }
              counts[relation] = relationCount;
            }

            await prisma.lead.updateMany({
              where: {
                id: { in: plan.duplicateIds },
                organizationId,
                deletedAt: { not: null },
              },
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
   * confirmar o merge de verdade (`POST /api/leads/dedup/merge`). Sem `maxGroups`, retorna
   * todos os grupos (contrato da main, descoberta em chunks de 500); com `maxGroups`
   * (clamp 1..500), exibe só o teto e reporta total/restantes (FIX-CODIGO-9-20261215).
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
    const cleanOrganizationId = cleanDedupOrganizationId(organizationId);
    const maxGroups = clampMaxGroups(options.maxGroups);
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: cleanOrganizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        const duplicates = await duplicateContactGroups(cleanOrganizationId);
        const totalGroups = duplicates.length;
        const displayed = maxGroups === undefined ? duplicates : duplicates.slice(0, maxGroups);
        // Descoberta em lote por chunk de 500 grupos (R2); sem teto, o retorno
        // segue com todos os grupos por contrato da API.
        const groups = [];
        for (const chunk of chunkDuplicateGroups(displayed)) {
          const rawContactIds = chunk.flatMap((g) => g.rawContactIds);
          const duplicateRows = await prisma.lead.findMany({
            where: {
              organizationId: cleanOrganizationId,
              contactId: { in: rawContactIds },
              deletedAt: null,
            },
            orderBy: { amount: 'desc' },
            select: {
              id: true,
              contactId: true,
              title: true,
              amount: true,
              currency: true,
              status: true,
              createdAt: true,
            },
          });
          const leadsByContact = groupLeadsByContactId(duplicateRows, chunk);
          for (const dup of chunk) {
            const leads = sortLeadsBySurvivorCriteria(leadsByContact.get(dup.contactId) ?? []).map(
              ({ contactId: _contactId, ...lead }) => lead,
            );
            if (leads.length <= 1) continue;
            const [survivor, ...duplicateLeads] = leads;
            groups.push({
              contactId: dup.contactId,
              survivorId: survivor.id,
              duplicateIds: duplicateLeads.map((l) => l.id),
              leads,
            });
          }
        }
        return { groups, totalGroups, groupsRemaining: totalGroups - displayed.length };
      },
    );
  }
}
