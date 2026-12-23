import { LeadFunnel, LeadStatus, type Prisma } from '@prisma/client';
import { AuditService } from '../../../../lib/audit/audit.service.js';
import { logger } from '../../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../../lib/prisma.js';
import { enrichmentQueue } from '../../../../lib/queue/enrichment.queue.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { BITRIX_FIELD_MAP } from '../bitrixFieldMap.js';
import { callBitrix, getConnectionWebhookUrl } from './client.js';
import { normalizeCustomFieldCode } from './customFieldCode.js';
import { applyInboundCustomFields, resolveEnumMaps } from './customFields.js';
import { acquireBitrixSyncLock, releaseBitrixSyncLock } from './idempotentSync.js';
import { findOwnershipConflict, notifyOwnershipConflict } from './ownershipGuard.js';
import { type BitrixUserOption, resolveBirthubUserIdByEmail } from './userMapping.js';

const DEAL_UF_CRM_CODES = BITRIX_FIELD_MAP.map((m) => m.dealCode).filter((c): c is string =>
  Boolean(c),
);

// ── Importação a partir de Deals (Negócios) — funil real com pipeline/etapa ────────────────────
//
// O objeto "Lead" do Bitrix é uma lista plana de status, sem pipeline — não corresponde ao funil
// de vendas real que o time usa no dia a dia (kanban de Negócios, com múltiplos pipelines:
// Comercial, Financeiro, Suporte Técnico etc.). Estas funções falam com crm.deal.* para permitir
// filtrar por pipeline + etapa + vendedor + mês/ano antes de escolher o que importar.

export interface BitrixDealPipeline {
  id: string;
  name: string;
}

export interface BitrixDealStage {
  id: string;
  name: string;
}

/**
 * Lista os pipelines (categorias) de Negócio configurados no portal — só o pipeline "Comercial".
 * Portais como o da Birth Hub 360 têm dezenas de pipelines operacionais (Financeiro, RH, Suporte
 * Técnico, Implantação...) que não são funil de vendas; misturar tudo na tela de importação do
 * Atlas (uma ferramenta de prospecção/CRM comercial) só traz ruído. Se o portal não tiver nenhum
 * pipeline chamado "Comercial" (caso do Birth Hub 360, cujas vendas vivem em Lead, não em Negócio), a
 * lista vem vazia e a aba Negócios não tem o que mostrar — a pessoa usa a aba Leads nesse caso.
 */
export async function getDealPipelines(
  organizationId: string,
  connectionId: string,
): Promise<BitrixDealPipeline[]> {
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connectionId);

  const data = await callBitrix<{ result: Array<{ ID: string; NAME: string }> }>(
    webhookUrl,
    'crm.dealcategory.list',
    {},
  );
  return data.result
    .filter((c) => c.NAME.trim().toLowerCase() === 'comercial')
    .map((c) => ({ id: c.ID, name: c.NAME }));
}

/** Lista as etapas de um pipeline específico de Negócio (STAGE_ID é prefixado por "C<pipeline>:"). */
export async function getDealStages(
  organizationId: string,
  connectionId: string,
  categoryId: string,
): Promise<BitrixDealStage[]> {
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connectionId);

  const data = await callBitrix<{ result: Array<{ STATUS_ID: string; NAME: string }> }>(
    webhookUrl,
    'crm.dealcategory.stage.list',
    { id: Number(categoryId) },
  );
  return data.result.map((s) => ({ id: s.STATUS_ID, name: s.NAME }));
}

/**
 * Lista usuários do portal para o filtro de vendedor. Alguns webhooks do Bitrix não têm escopo
 * `user` habilitado (comum em webhooks criados só com escopo de CRM) — nesse caso devolve uma
 * lista vazia em vez de derrubar a tela inteira; a UI cai para exibir o ID bruto do responsável.
 */
export async function getBitrixUsers(
  organizationId: string,
  connectionId: string,
): Promise<BitrixUserOption[]> {
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connectionId);

  try {
    const data = await callBitrix<{
      result: Array<{ ID: string; NAME?: string; LAST_NAME?: string; EMAIL?: string }>;
    }>(webhookUrl, 'user.get', { filter: { ACTIVE: true } });
    return data.result
      .map((u) => ({
        id: u.ID,
        name: [u.NAME, u.LAST_NAME].filter(Boolean).join(' ') || `Usuário #${u.ID}`,
        email: u.EMAIL?.trim().toLowerCase() || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  } catch (err: any) {
    logger.warn(
      { err, organizationId },
      '[bitrix] Sem escopo "user" no webhook — filtro de vendedor cairá para ID bruto',
    );
    return [];
  }
}

interface BitrixDealRaw {
  ID: string;
  TITLE?: string;
  CATEGORY_ID?: string;
  STAGE_ID?: string;
  ASSIGNED_BY_ID?: string;
  DATE_CREATE?: string;
  OPPORTUNITY?: string;
  CONTACT_ID?: string;
  COMPANY_ID?: string;
  COMMENTS?: string;
  LEAD_ID?: string;
  // Índice aberto para os UF_CRM_* de BITRIX_FIELD_MAP (lado Deal) — ver mesmo comentário em
  // BitrixLeadRaw (leads.ts).
  [ufCrmCode: string]: unknown;
}

export interface BitrixDealSummary {
  id: string;
  title: string;
  stageLabel: string;
  assignedById: string | null;
  dateCreate: string | null;
  opportunity: string | null;
  alreadyImported: boolean;
}

export interface BitrixDealFilters {
  categoryId?: string;
  stageId?: string;
  assignedById?: string;
  /** 1-12. Só tem efeito junto com `year` — mês sozinho seria ambíguo entre anos diferentes. */
  month?: number;
  year?: number;
  /** Busca parcial pelo título (nome da empresa/negócio) — resolvida no servidor do Bitrix. */
  search?: string;
  /** Filtro por valor exato de um campo qualquer (ex.: UF_CRM_1234567890) — código resolvido
   * via getEntityFields, valor digitado livremente pela pessoa na tela. Os dois precisam vir
   * juntos; um sem o outro é ignorado. */
  customFieldCode?: string;
  customFieldValue?: string;
}

/**
 * Lista uma página de Negócios do Bitrix24 para o usuário escolher o que importar — mesmo
 * princípio de listBitrixLeads (nunca grava sozinho). Filtros são resolvidos num objeto Bitrix
 * `filter` server-side, em vez de paginar tudo e filtrar no cliente (o portal tem centenas de
 * registros; filtrar aqui evita o usuário ter que passar página por página procurando).
 */
export async function listBitrixDeals(
  organizationId: string,
  connectionId: string,
  start: number,
  filters: BitrixDealFilters = {},
): Promise<{ deals: BitrixDealSummary[]; next: number | null; total: number }> {
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connectionId);

  // Sem categoryId explícito ("Todos os pipelines" no filtro), resolve o pipeline Comercial e
  // filtra por ele mesmo assim — sem isso, "Todos" vazaria negócios de pipelines operacionais
  // (Financeiro, RH, Suporte...) que getDealPipelines já esconde da lista de opções. Se o portal
  // não tem pipeline Comercial (ex.: Birth Hub 360, cujas vendas vivem em Lead), não existe "todos os
  // negócios relevantes" pra cair como fallback — devolve vazio em vez de vazar o portal inteiro.
  let categoryId = filters.categoryId;
  if (!categoryId) {
    const [comercial] = await getDealPipelines(organizationId, connectionId);
    if (!comercial) return { deals: [], next: null, total: 0 };
    categoryId = comercial.id;
  }

  const filter: Record<string, unknown> = {};
  const safeCustomFieldCode = normalizeCustomFieldCode(filters.customFieldCode);
  if (categoryId) filter.CATEGORY_ID = categoryId;
  if (filters.stageId) filter.STAGE_ID = filters.stageId;
  if (filters.assignedById) filter.ASSIGNED_BY_ID = filters.assignedById;
  if (filters.search?.trim()) filter['%TITLE'] = filters.search.trim();
  if (safeCustomFieldCode && filters.customFieldValue?.trim())
    filter[safeCustomFieldCode] = filters.customFieldValue.trim();
  if (filters.month && filters.year) {
    const start_ = new Date(Date.UTC(filters.year, filters.month - 1, 1));
    const end_ = new Date(Date.UTC(filters.year, filters.month, 1));
    filter['>=DATE_CREATE'] = start_.toISOString().slice(0, 10);
    filter['<DATE_CREATE'] = end_.toISOString().slice(0, 10);
  } else if (filters.year) {
    filter['>=DATE_CREATE'] = `${filters.year}-01-01`;
    filter['<DATE_CREATE'] = `${filters.year + 1}-01-01`;
  }

  const [data] = await Promise.all([
    callBitrix<{ result: BitrixDealRaw[]; next?: number; total: number }>(
      webhookUrl,
      'crm.deal.list',
      {
        filter,
        select: [
          'ID',
          'TITLE',
          'CATEGORY_ID',
          'STAGE_ID',
          'ASSIGNED_BY_ID',
          'DATE_CREATE',
          'OPPORTUNITY',
          'CONTACT_ID',
          'COMPANY_ID',
          ...DEAL_UF_CRM_CODES,
        ],
        order: { DATE_CREATE: 'DESC' },
        start,
      },
    ),
  ]);

  const bitrixIds = data.result.map((r) => r.ID);
  const imported =
    bitrixIds.length > 0
      ? await prisma.lead.findMany({
          where: { organizationId, bitrixDealId: { in: bitrixIds } },
          select: { bitrixDealId: true },
        })
      : [];

  // Nomes de etapa dependem do pipeline (STAGE_ID é prefixado por "C<pipeline>:") — resolve só
  // os pipelines que realmente apareceram nesta página, em vez de carregar todos de antemão.
  const categoryIds = [
    ...new Set(data.result.map((d) => d.CATEGORY_ID).filter((v): v is string => Boolean(v))),
  ];
  const stageLabelsByCategory = new Map<string, Map<string, string>>();
  await Promise.all(
    categoryIds.map(async (categoryId) => {
      const stages = await getDealStages(organizationId, connectionId, categoryId);
      stageLabelsByCategory.set(categoryId, new Map(stages.map((s) => [s.id, s.name])));
    }),
  );

  const importedIds = new Set(imported.map((l) => l.bitrixDealId));

  const deals: BitrixDealSummary[] = data.result.map((raw) => ({
    id: raw.ID,
    title: raw.TITLE || `Negócio #${raw.ID}`,
    stageLabel:
      (raw.CATEGORY_ID &&
        raw.STAGE_ID &&
        stageLabelsByCategory.get(raw.CATEGORY_ID)?.get(raw.STAGE_ID)) ||
      raw.STAGE_ID ||
      'Desconhecida',
    assignedById: raw.ASSIGNED_BY_ID || null,
    dateCreate: raw.DATE_CREATE || null,
    opportunity: raw.OPPORTUNITY || null,
    alreadyImported: importedIds.has(raw.ID),
  }));

  return { deals, next: data.next ?? null, total: data.total };
}

/** Mesmo princípio de findUnimportedBitrixLeadIds (leads.ts) — varre páginas até juntar `limit` negócios ainda não importados ou esgotar o portal. */
export async function findUnimportedBitrixDealIds(
  organizationId: string,
  connectionId: string,
  limit: number,
  filters: BitrixDealFilters = {},
  maxPagesScanned = 20,
): Promise<{ ids: string[]; pagesExhausted: boolean; pagesScanned: number }> {
  const ids: string[] = [];
  const seen = new Set<string>();
  let start: number | null = 0;
  let pagesScanned = 0;
  let cursorStuck = false;

  while (start !== null && ids.length < limit && pagesScanned < maxPagesScanned) {
    const page = await listBitrixDeals(organizationId, connectionId, start, filters);
    pagesScanned++;
    for (const deal of page.deals) {
      // Inserções concorrentes deslocam as páginas: sem dedup o mesmo ID entra duas vezes
      // na seleção e consome vaga do limit (o import depois conta o segundo como skipped).
      if (!deal.alreadyImported && !seen.has(deal.id)) {
        seen.add(deal.id);
        ids.push(deal.id);
      }
      if (ids.length >= limit) break;
    }
    // Cursor que não avança releria a mesma página até o teto — encerra como incompleto.
    if (page.next !== null && page.next <= start) {
      cursorStuck = true;
      break;
    }
    start = page.next;
  }

  return {
    ids: ids.slice(0, limit),
    pagesExhausted: start === null && !cursorStuck,
    pagesScanned,
  };
}

/**
 * Importa só os Negócios cujo ID a pessoa marcou na tela — pula o que já foi importado antes. A
 * mesma proteção de corrida de importSelectedBitrixLeads (constraint única no banco + P2002
 * tratado como skipped) se aplica aqui via `@@unique([organizationId, bitrixDealId])`.
 */
export async function importSelectedBitrixDeals(
  organizationId: string,
  connectionId: string,
  bitrixDealIds: string[],
  /** Mesmo raciocínio de importSelectedBitrixLeads: fecha a brecha de um CLOSER/SDR montar a
   * requisição de import na mão com IDs fora do próprio escopo. */
  restrictToAssignedById?: string,
): Promise<{
  imported: number;
  skipped: number;
  skippedConflicts: number;
  skippedNotOwned: number;
  failed: number;
  /** IDs (Atlas) dos leads/negócios criados nesta chamada — ver mesmo campo em leads.ts. */
  importedLeadIds: string[];
}> {
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connectionId);
  if (bitrixDealIds.length === 0)
    return {
      imported: 0,
      skipped: 0,
      skippedConflicts: 0,
      skippedNotOwned: 0,
      failed: 0,
      importedLeadIds: [],
    };
  if (bitrixDealIds.length > 100)
    throw new AppError('Selecione no máximo 100 negócios por vez.', 400);

  const [enumMaps, bitrixUsers] = await Promise.all([
    resolveEnumMaps(webhookUrl, 'deal'),
    getBitrixUsers(organizationId, connectionId),
  ]);
  const bitrixUserEmailById = new Map(bitrixUsers.map((u) => [u.id, u.email]));
  let imported = 0;
  let skipped = 0;
  let skippedConflicts = 0;
  let skippedNotOwned = 0;
  let failed = 0;
  const importedLeadIds: string[] = [];

  for (const bitrixDealId of bitrixDealIds) {
    // Paridade com leads.ts: trava por negócio evita que tick automático + importação manual
    // (ou dois ticks de réplicas distintas no mesmo processo) processem o mesmo deal em
    // paralelo — o unique [organizationId, bitrixDealId] já impedia o duplicado final, mas
    // só depois de gastar chamadas Bitrix e abrir transação que sofreria rollback.
    const lockToken = acquireBitrixSyncLock(organizationId, 'deal', bitrixDealId);
    if (!lockToken) {
      skipped++;
      continue;
    }
    // Mesmo raciocínio de leads.ts: todo o corpo por item vive dentro deste try/catch externo —
    // uma exceção não-P2002 não derruba mais a importação inteira, só o item atual (contado em
    // `failed`).
    try {
      const existing = await prisma.lead.findFirst({
        where: { organizationId, bitrixDealId },
        select: { id: true },
      });
      if (existing) {
        skipped++;
        continue;
      }

      const { result: deal } = await callBitrix<{ result: BitrixDealRaw }>(
        webhookUrl,
        'crm.deal.get',
        { id: bitrixDealId },
      );
      if (restrictToAssignedById && deal.ASSIGNED_BY_ID !== restrictToAssignedById) {
        skippedNotOwned++;
        continue;
      }

      let contactName = '';
      let phone: string | null = null;
      let email: string | null = null;
      let contactRoleFromApi: string | null = null;
      if (deal.CONTACT_ID) {
        try {
          const { result: contact } = await callBitrix<{
            result: {
              NAME?: string;
              LAST_NAME?: string;
              POST?: string;
              PHONE?: Array<{ VALUE: string }>;
              EMAIL?: Array<{ VALUE: string }>;
            };
          }>(webhookUrl, 'crm.contact.get', { id: deal.CONTACT_ID });
          contactName = [contact.NAME, contact.LAST_NAME].filter(Boolean).join(' ');
          phone = contact.PHONE?.[0]?.VALUE || null;
          email = contact.EMAIL?.[0]?.VALUE || null;
          contactRoleFromApi = contact.POST || null;
        } catch (err: any) {
          logger.warn(
            { err, bitrixDealId, contactId: deal.CONTACT_ID },
            '[bitrix] Falha ao buscar contato do negócio — segue sem esses dados',
          );
        }
      }

      let tradeName = deal.TITLE || `Negócio Bitrix #${deal.ID}`;
      if (deal.COMPANY_ID) {
        try {
          const { result: company } = await callBitrix<{ result: { TITLE?: string } }>(
            webhookUrl,
            'crm.company.get',
            { id: deal.COMPANY_ID },
          );
          tradeName = company.TITLE || tradeName;
        } catch (err: any) {
          logger.warn(
            { err, bitrixDealId, companyId: deal.COMPANY_ID },
            '[bitrix] Falha ao buscar empresa do negócio — usando título do negócio',
          );
        }
      }

      const stageLabel =
        deal.CATEGORY_ID && deal.STAGE_ID
          ? (await getDealStages(organizationId, connectionId, deal.CATEGORY_ID)).find(
              (s) => s.id === deal.STAGE_ID,
            )?.name || deal.STAGE_ID
          : null;

      const {
        qualification,
        leadFields: rawLeadFields,
        contactRole,
        contactFields,
      } = applyInboundCustomFields(deal, 'deal', enumMaps);
      const leadFields = rawLeadFields;

      const assigneeEmail = deal.ASSIGNED_BY_ID
        ? (bitrixUserEmailById.get(deal.ASSIGNED_BY_ID) ?? null)
        : null;
      // Lead.owner grava User.id (não o nome) para casar com a convenção de leads criados no
      // app — ver .agents/handoffs/onda-7/04-para-06-owner-bitrix-nome-nao-id.md.
      const ownerId = await resolveBirthubUserIdByEmail(organizationId, assigneeEmail);

      const conflict = await findOwnershipConflict(organizationId, { phone, email }, ownerId);
      if (conflict) {
        skippedConflicts++;
        await notifyOwnershipConflict(organizationId, conflict, tradeName);
        logger.info(
          { organizationId, bitrixDealId, conflict },
          '[bitrix] Import bloqueado — contato já pertence a outro responsável',
        );
        continue;
      }

      try {
        // DEBT-0020 (mesmo débito de leads.ts): Company, Contact e Lead precisam comitar
        // JUNTOS — antes, uma falha no `lead.create` deixava Company/Contact órfãos commitados.
        // `runInTransaction` faz rollback de tudo se qualquer etapa falhar; o enriquecimento
        // (enrichmentQueue) é efeito externo e fica DEPOIS do commit.
        const created = await runInTransaction(
          async () => {
            const company = await prisma.company.create({
              data: {
                legalName: tradeName,
                tradeName,
                phones: phone ? [phone] : [],
                emails: email ? [email] : [],
                segment: 'Importado do Bitrix24 (Negócio)',
                observations: deal.COMMENTS || null,
                organizationId,
                tags: ['Bitrix24'],
                // Habilita o writeback do Copiloto Comercial IA (entityType COMPANY) — ver
                // Company.bitrixCompanyId no schema.
                bitrixCompanyId: deal.COMPANY_ID || null,
              },
            });

            const contact = contactName
              ? await prisma.contact.create({
                  data: {
                    name: contactName,
                    phone,
                    email,
                    role: contactFields.role || contactRole || contactRoleFromApi,
                    linkedin: contactFields.linkedin ?? null,
                    companyId: company.id,
                    organizationId,
                    // Habilita o writeback do Copiloto Comercial IA (entityType CONTACT) — ver
                    // Contact.bitrixContactId no schema.
                    bitrixContactId: deal.CONTACT_ID || null,
                  },
                })
              : null;

            const lead = await prisma.lead.create({
              data: {
                status: LeadStatus.Lead_Recebido,
                // DATA-005 (Sprint 05/Onda 17): importado via crm.deal.get — sem isto o Lead
                // ficava no default do schema (LeadFunnel.Lead), quebrando a segmentação usada
                // por PrismaCommercialIntelligenceRepository/crm360.service.ts (que esperam
                // funnel=Negocio para todo negócio real).
                funnel: LeadFunnel.Negocio,
                source: 'Bitrix24 (importado via Negócio)',
                companyId: company.id,
                contactId: contact?.id,
                organizationId,
                owner: ownerId,
                bitrixDealId: deal.ID,
                bitrixStageLabel: stageLabel,
                qualification: Object.keys(qualification).length > 0 ? qualification : undefined,
                ...leadFields,
              } as Prisma.LeadUncheckedCreateInput,
            });
            await AuditService.log({
              action: 'IMPORT',
              entity: 'Lead',
              entityId: lead.id,
              tenantId: organizationId,
              afterState: { bitrixDealId: deal.ID, source: 'crm.deal.get' },
            });
            return { companyId: company.id, leadId: lead.id };
          },
          { organizationId },
        );
        imported++;
        importedLeadIds.push(created.leadId);
        // Mesmo motivo do leads.ts: importação de Negócio também não traz CNPJ do Bitrix,
        // então usa o mesmo enfileiramento de POST /companies para enriquecer depois.
        // Pós-commit: se o tx acima fez rollback, esta empresa não existe.
        await enrichmentQueue?.add('enrich-company', {
          companyId: created.companyId,
          organizationId,
        });
      } catch (err: any) {
        if ((err as { code?: string })?.code === 'P2002') {
          skipped++;
          logger.info(
            { organizationId, bitrixDealId },
            '[bitrix] Import concorrente do mesmo negócio detectado (unique constraint) — contado como já importado',
          );
        } else {
          throw err;
        }
      }
    } catch (err: any) {
      failed++;
      logger.error(
        { err, organizationId, bitrixDealId },
        '[bitrix] Falha ao importar item — contabilizado como falha, importação continua para os demais',
      );
    } finally {
      releaseBitrixSyncLock(organizationId, 'deal', bitrixDealId, lockToken);
    }
  }

  logger.info(
    { organizationId, imported, skipped, skippedConflicts, skippedNotOwned, failed },
    '[bitrix] Importação de negócios concluída',
  );
  return { imported, skipped, skippedConflicts, skippedNotOwned, failed, importedLeadIds };
}
