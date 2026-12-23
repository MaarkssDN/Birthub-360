import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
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
    where: { organizationId, contactId: { not: null } },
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

function contactIdWhere(group: DuplicateContactGroup): string | { in: string[] } {
  return group.rawContactIds.length === 1 ? group.rawContactIds[0] : { in: group.rawContactIds };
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
 * RES-002/MIS-016 — ordenação decidida por Marcelo (13/12/2026): maior `amount` sobrevive,
 * lead com `amount` vence lead sem `amount` (NULLS LAST — o default do Postgres em DESC é
 * NULLS FIRST) e empate desempata deterministicamente pelo menor `id`. Constante única para
 * prévia e merge escolherem o mesmo sobrevivente por construção.
 * SQL equivalente: ORDER BY amount DESC NULLS LAST, id ASC.
 */
const LEAD_DEDUP_ORDER_BY = [{ amount: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }] as const;

/**
 * CRM-002 (auditoria de débito técnico, `docs/audits/repository-debt-audit/agents/CRM.md`) —
 * bug crítico corrigido aqui. Antes desta correção, `deduplicateByEmail` tinha dois problemas
 * graves, ambos resolvidos abaixo:
 *
 * 1. Instanciava seu PRÓPRIO `new PrismaClient()` em vez de importar o singleton compartilhado
 *    (`src/lib/prisma.ts`). Esse client cru não seta `app.current_tenant_id`, exigido pela
 *    policy `FORCE ROW LEVEL SECURITY` de `Lead`/`Activity`/`Note`/`TimelineEvent` (migration
 *    `20260722020322_enable_rls`) — em Postgres real, com RLS de fato aplicado, a query via esse
 *    client via/afetava ZERO linhas (no-op silencioso), exatamente o mesmo bug já documentado e
 *    corrigido em `deduplication.worker.ts` para `Contact.groupBy` (ver o comentário grande nesse
 *    arquivo). Em qualquer ambiente onde a RLS não estivesse de fato ativa, o efeito seria o
 *    oposto e pior: um hard-delete cru, sem escopo de tenant nem trilha de auditoria. Corrigido
 *    usando o `prisma` estendido de `src/lib/prisma.ts` dentro de
 *    `requestContext.run({ tenantId: organizationId }, ...)` — o mesmo padrão usado por todo
 *    outro job/worker deste módulo que mexe em Lead (ver `deduplication.worker.ts`,
 *    `followUp.worker.ts`, `autoAnonymizeDisqualified.worker.ts`).
 * 2. Fazia `prisma.lead.deleteMany` — um hard cascade delete (schema: `Activity`/`Note`/
 *    `TimelineEvent` têm `onDelete: Cascade` para `Lead`), sem preservar nem mesclar dado
 *    dependente, e sem nenhuma trilha de auditoria — bypassando o mesmo mecanismo de
 *    soft-delete/auditoria que toda outra operação destrutiva de Lead deste código usa (ver
 *    `$allOperations` em `src/lib/prisma.ts`, seções "Soft Delete" e "Audit Log"). Ao rodar
 *    através do `prisma` estendido (em vez do client cru), `deleteMany` sobre `Lead` — um model
 *    "auditable" — já é automaticamente interceptado e convertido num `updateMany` que marca
 *    `deletedAt`/`deletedBy`/`deleteReason`, nunca uma remoção física de linha, e gera uma
 *    entrada em `AuditLog`. Antes desse soft-delete, esta função agora reatribui
 *    Note/Activity/TimelineEvent (os itens citados no CRM-002 — "notes/activities/timeline") do
 *    lead duplicado para o lead sobrevivente, para que esse conteúdo real não desapareça do
 *    histórico do contato.
 *
 * CRM-002/003 (Onda CRM/RevOps, decisão do usuário: religar de vez): o TODO acima documentava um
 * merge parcial (só Note/Activity/TimelineEvent). Completo agora — reatribui TODAS as ~19 relações
 * restantes que referenciam `leadId` no schema (`prisma/schema.prisma`) para o lead sobrevivente,
 * na mesma transação, antes do soft-delete: `LeadStageHistory`, `LeadFieldChange`, `CrmDealItem`,
 * `CrmCommercialDocument`, `CallSuppression`, `WhatsAppMessage`, `ConversationSignal`,
 * `CopilotoConversation`, `CopilotoDealHealthSnapshot`, `BitrixSyncLog`, `VoiceCallLog`,
 * `OptOutRecord`, `Prospect`, `MesaTratamentoTreatment`, `CadenceRun`, `EmailMessage`,
 * `CadenceCalendarEvent`, `DealClosureEvent` e `Attachment`. Nenhuma dessas 19 tem `@@unique`
 * envolvendo `leadId` (conferido em todo o schema), então um `updateMany` em lote nunca colide com
 * uma linha já existente do lead sobrevivente.
 *
 * De propósito, esta sequência NÃO usa um `prisma.$transaction([...])` envolvendo as chamadas —
 * cada operação sobre o client estendido já abre sua PRÓPRIA transação interativa internamente
 * (`executeWithRls` em `src/lib/prisma.ts`, necessária pra setar `app.current_tenant_id` via
 * `SET LOCAL` antes da query real). O comentário grande em `executeWithRls` documenta um achado
 * real do Prisma 7 (Onda 9): combinar `$executeRawUnsafe` com uma promise que atravessa a cadeia
 * de extensão dentro de um `$transaction` array-form não garante que a segunda operação realmente
 * chegue ao Postgres dentro da mesma transação — foi corrigido migrando para transação interativa
 * POR CHAMADA, não combinando chamadas numa transação externa. Se uma reatribuição falhar no meio
 * da sequência, o erro sobe (sem catch mascarando) e o Lead nunca chega a ser soft-deletado — as
 * reatribuições já aplicadas ficam de pé (idempotentes: rodar de novo só reatribui o que ainda
 * aponta pro duplicado), nunca um estado pior que o inicial.
 *
 * Agora tem caller real: `POST /api/leads/dedup/preview` (dry-run, mostra os grupos antes de
 * mesclar) e `POST /api/leads/dedup/merge` (executa), ambos em
 * `src/features/crm/routes/leadDedup.routes.ts` — ver UI em `LeadDedupPanel.tsx`.
 */
/**
 * Agrupa as linhas de UMA query em lote pelos contactIds duplicados,
 * preservando a ordem dos grupos do `groupBy` e, dentro de cada grupo, a
 * ordem recebida (`amount desc` — sobrevivente primeiro). Cora 16 (P1-2):
 * a descoberta era 1 `findMany` POR GRUPO (G grupos = G queries + groupBy);
 * agora é groupBy + 1 findMany com `contactId IN (...)` e select enxuto.
 * Os ~22 `updateMany` sequenciais por grupo no merge NÃO mudam: sequencial
 * é intencional (transação RLS por chamada, idempotência em falha parcial —
 * ver doc da classe).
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

export class LeadDeduplicationService {
  /**
   * Busca leads duplicados com o mesmo contato dentro de uma organização e os mescla,
   * preservando o lead de maior valor comercial.
   */
  async deduplicateByEmail(rawOrganizationId: string): Promise<{ merged: number }> {
    const organizationId = cleanDedupOrganizationId(rawOrganizationId);
    return requestContext.run({ tenantId: organizationId }, async () => {
      try {
        // Agrupamentos de contactId (forma limpa) com mais de 1 lead — FIX-DEDUP-40.
        const duplicates = await duplicateContactGroups(organizationId);

        const contactIds = duplicates
          .map((dup) => dup.contactId)
          .filter((id): id is string => id != null);
        if (contactIds.length === 0) {
          return { merged: 0 };
        }

        let mergedCount = 0;

        // Descoberta em lote por chunk (pr-951 R2) combinada com FIX-DEDUP-40 (rawContactIds)
        // e FIX-DEDUP-46 (sortLeadsBySurvivorCriteria em memória).
        for (const chunk of chunkDuplicateGroups(duplicates)) {
          const rawContactIds = chunk.flatMap((g) => g.rawContactIds);
          const duplicateRows = await prisma.lead.findMany({
            where: { organizationId, contactId: { in: rawContactIds } },
            select: { id: true, contactId: true, amount: true, createdAt: true },
            orderBy: { amount: 'desc' },
        for (const dup of duplicates) {
          if (!dup.contactId) continue;

          const leads = await prisma.lead.findMany({
            where: { organizationId, contactId: dup.contactId },
            orderBy: [...LEAD_DEDUP_ORDER_BY], // Maior valor sobrevive; NULL por último; empate pelo menor id (RES-002)
          });
          const leadsByContact = groupLeadsByContactId(duplicateRows, chunk);
        for (const dup of duplicates) {
          // FIX-DEDUP-46: sobrevivente pelo critério determinístico em
          // memória (maior valor, sem valor por último), não pelo orderBy cru.
          const leads = sortLeadsBySurvivorCriteria(
            await prisma.lead.findMany({
              where: { organizationId, contactId: contactIdWhere(dup) },
            }),
          );

          for (const dup of chunk) {
            const contactId = dup.contactId;
            const leads = sortLeadsBySurvivorCriteria(leadsByContact.get(contactId) ?? []);

            if (leads.length > 1) {
              const [survivor, ...duplicateLeads] = leads;
              const duplicateIds = duplicateLeads.map((l) => l.id);
            // Preserva o conteúdo real dos leads duplicados reatribuindo pro sobrevivente ANTES
            // de soft-deletar — merge completo, ver doc da classe pra lista completa e por que
            // cada chamada roda sequencial (não dentro de um $transaction externo).
            await prisma.note.updateMany({
              // FIX-LEADS-TENANT-5: escopo pelo pai (Note/TimelineEvent sem organizationId).
              where: { leadId: { in: duplicateIds }, lead: { organizationId } },
              data: { leadId: survivor.id },
            });
            await prisma.timelineEvent.updateMany({
              where: { leadId: { in: duplicateIds }, lead: { organizationId } },
              data: { leadId: survivor.id },
            });
            await prisma.activity.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.attachment.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.leadStageHistory.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.leadFieldChange.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.crmDealItem.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.crmCommercialDocument.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.callSuppression.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.whatsAppMessage.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.conversationSignal.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.copilotoConversation.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.copilotoDealHealthSnapshot.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.bitrixSyncLog.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.voiceCallLog.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.optOutRecord.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.prospect.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.mesaTratamentoTreatment.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.cadenceRun.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.emailMessage.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.cadenceCalendarEvent.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });
            await prisma.dealClosureEvent.updateMany({
              where: { leadId: { in: duplicateIds }, organizationId },
              data: { leadId: survivor.id },
            });

              // Preserva o conteúdo real dos leads duplicados reatribuindo pro sobrevivente ANTES
              // de soft-deletar — merge completo, ver doc da classe pra lista completa e por que
              // cada chamada roda sequencial (não dentro de um $transaction externo).
              await prisma.note.updateMany({
                // FIX-LEADS-TENANT-5: escopo pelo pai (Note/TimelineEvent sem organizationId).
                where: { leadId: { in: duplicateIds }, lead: { organizationId } },
                data: { leadId: survivor.id },
              });
              await prisma.timelineEvent.updateMany({
                where: { leadId: { in: duplicateIds }, lead: { organizationId } },
                data: { leadId: survivor.id },
              });
              await prisma.activity.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.attachment.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.leadStageHistory.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.leadFieldChange.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.crmDealItem.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.crmCommercialDocument.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.callSuppression.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.whatsAppMessage.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.conversationSignal.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.copilotoConversation.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.copilotoDealHealthSnapshot.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.bitrixSyncLog.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.voiceCallLog.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.optOutRecord.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.prospect.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.mesaTratamentoTreatment.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.cadenceRun.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.emailMessage.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.cadenceCalendarEvent.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });
              await prisma.dealClosureEvent.updateMany({
                where: { leadId: { in: duplicateIds }, organizationId },
                data: { leadId: survivor.id },
              });

              // Soft-delete (não hard-delete): sobre o `prisma` estendido, `deleteMany` em `Lead`
              // é interceptado por `$allOperations` (src/lib/prisma.ts) e vira um `updateMany`
              // marcando deletedAt/deletedBy/deleteReason, com trilha em AuditLog — nunca uma
              // remoção física de linha.
              await prisma.lead.deleteMany({
                where: {
                  id: { in: duplicateIds },
                  organizationId,
                },
              });

              mergedCount += duplicateIds.length;
              logger.info(
                `Deduplicated ${duplicateIds.length} leads for contact ${contactId} (survivor: ${survivor.id})`,
              );
            }
          }
        }

        return { merged: mergedCount };
      } catch (error: any) {
        logger.error({ err: error, organizationId }, 'Falha na deduplicação de leads');
        throw error;
      }
    });
  }

  /**
   * Mesmo agrupamento de `deduplicateByEmail`, só leitura — nenhum dado é alterado. Usado pela UI
   * (`LeadDedupPanel.tsx`) para mostrar os grupos e o sobrevivente calculado ANTES de o usuário
   * confirmar o merge de verdade (`POST /api/leads/dedup/merge`).
   */
  async previewDuplicates(organizationId: string): Promise<{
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
    return requestContext.run({ tenantId: cleanOrganizationId }, async () => {
      const duplicates = await duplicateContactGroups(cleanOrganizationId);

      const contactIds = duplicates
        .map((dup) => dup.contactId)
        .filter((id): id is string => id != null);
      // Descoberta em lote por chunk de 500 grupos (R2); o retorno segue
      // com todos os grupos por contrato da API.
      const groups = [];
      for (const chunk of chunkDuplicateGroups(duplicates)) {
        const rawContactIds = chunk.flatMap((g) => g.rawContactIds);
        const duplicateRows = await prisma.lead.findMany({
          where: { organizationId: cleanOrganizationId, contactId: { in: rawContactIds } },
          orderBy: { amount: 'desc' },
      for (const dup of duplicates) {
        if (!dup.contactId) continue;
        const leads = await prisma.lead.findMany({
          where: { organizationId, contactId: dup.contactId },
          orderBy: [...LEAD_DEDUP_ORDER_BY],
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
      for (const dup of duplicates) {
        const leads = sortLeadsBySurvivorCriteria(
          await prisma.lead.findMany({
            where: { organizationId: cleanOrganizationId, contactId: contactIdWhere(dup) },
            select: {
              id: true,
              title: true,
              amount: true,
              currency: true,
              status: true,
              createdAt: true,
            },
          }),
        );
        if (leads.length <= 1) continue;
        const [survivor, ...duplicateLeads] = leads;
        groups.push({
          contactId: dup.contactId,
          survivorId: survivor.id,
          duplicateIds: duplicateLeads.map((l) => l.id),
          leads,
      }
      return { groups };
    });
  }
}
