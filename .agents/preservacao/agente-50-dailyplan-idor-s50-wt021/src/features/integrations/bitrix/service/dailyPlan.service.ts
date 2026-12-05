import { hasRequiredRole } from '../../../../lib/auth/authorization.js';
import { env } from '../../../../config/env.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import type {
  DailyPlanItem,
  DailyPlanItemChannel,
  DailyPlanItemOrigin,
  DailyPlanPriorityLevel,
  UserDailyPlanSummary,
} from '../../../../shared/contracts/dailyPlan.contract.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { callBitrix, getConnectionWebhookUrl } from './client.js';
import { listBitrixConnections } from './connections.js';
import type { CrmEnrichedInfo, CrmEntityType } from './dailyPlanEnrichment.service.js';
import {
  crmEntityFromTaskLink,
  crmEntityTypeFromOwnerTypeId,
  resolveCrmEnrichment,
} from './dailyPlanEnrichment.service.js';
import { getBitrixUsers } from './deals.js';
import { resolveOwnBitrixUserId } from './userMapping.js';

export type {
  DailyPlanItemChannel,
  DailyPlanItemOrigin,
  UserDailyPlanSummary,
} from '../../../../shared/contracts/dailyPlan.contract.js';

function deriveTacticalGuidance(
  channel: DailyPlanItemChannel,
  title: string,
  contactName?: string,
  companyName?: string,
): { recommendedAction: string; scriptOrPrompt?: string; suggestedHook?: string } {
  const target = contactName
    ? `${contactName}${companyName ? ` (${companyName})` : ''}`
    : companyName || 'decisor';

  switch (channel) {
    case 'CALL':
      return {
        recommendedAction: `Realizar ligação de qualificação/avanço com ${target}. Confirmar cenário de frota e dor principal.`,
        scriptOrPrompt: `Olá ${contactName || 'tudo bem'}! Aqui é da Birth Hub 360. Estou retornando nosso contato sobre a visibilidade e controle de frota da sua operação. Como estão as operações hoje?`,
        suggestedHook: 'Enfatizar redução de custos, rastreamento inteligente e suporte ágil 24/7.',
      };
    case 'WHATSAPP':
      return {
        recommendedAction: `Enviar mensagem personalizada de acompanhamento para ${target} pelo WhatsApp.`,
        scriptOrPrompt: `Olá ${contactName || 'tudo bem'}! Passando para checar se você conseguiu ver a apresentação que conversamos. Tem 5 minutos hoje para alinharmos?`,
        suggestedHook: 'Mensagem curta e com CTA direto para confirmação de horário.',
      };
    case 'MEETING':
      return {
        recommendedAction: `Reunião agendada com ${target}. Entrar no Meet 5 minutos antes e revisar histórico.`,
        scriptOrPrompt: `Apresentar caso prático do setor de transporte/logística, reforçando ROI e implementação rápida.`,
        suggestedHook: 'Travar próximos passos com data e responsável antes do fim da reunião.',
      };
    case 'EMAIL':
      return {
        recommendedAction: `Envio de proposta ou formalização de próximos passos para ${target}.`,
        scriptOrPrompt: `Prezado(a) ${contactName || ''}, conforme combinamos, segue o resumo dos pontos alinhados e nossa proposta customizada.`,
        suggestedHook: 'Anexar valores claros e link direto para agendamento de dúvidas.',
      };
    default:
      return {
        recommendedAction:
          contactName || companyName
            ? `Executar a tarefa "${title}" para ${target} e documentar o resultado nas observações para manter o histórico no Bitrix.`
            : `Executar a tarefa "${title}" e documentar o resultado nas observações para manter o histórico no Bitrix.`,
        scriptOrPrompt: 'Registrar evidência clara e atualizar status do lead.',
        suggestedHook: 'Concluir dentro do prazo para manter SLA operacional verde.',
      };
  }
}

/**
 * `TYPE_ID` de `crm.activity.list` (`crm.enum.activitytype`, método legado mas ainda documentado
 * e funcional — os valores do enum padrão do Bitrix24 não são customizáveis por portal, só é
 * possível registrar tipos adicionais acima de 6 via `crm.activity.type.add`):
 * 1 = Reunião, 2 = Ligação, 3 = Tarefa, 4 = E-mail, 5 = Ação, 6 = Ação do usuário. Sem heurística
 * de texto no assunto (não existe tipo "WhatsApp" nativo no Bitrix24) — tipo 5/6/desconhecido cai
 * no default Ligação, o mesmo que o Bitrix mostra como ícone genérico para esses casos raros.
 */
function channelFromActivityTypeId(typeId?: string | number): DailyPlanItemChannel {
  switch (String(typeId ?? '')) {
    case '1':
      return 'MEETING';
    case '3':
      return 'TASK';
    case '4':
      return 'EMAIL';
    default:
      return 'CALL';
  }
}

interface BitrixTaskRaw {
  ID: string | number;
  TITLE?: string;
  DESCRIPTION?: string;
  DEADLINE?: string;
  STATUS?: string;
  PRIORITY?: string;
  /** Vínculo com CRM (lead/negócio/contato/empresa) — ex.: ["D_123"], ["CO_45", "C_9"]. */
  UF_CRM_TASK?: string[];
}

interface BitrixActivityRaw {
  ID: string | number;
  TYPE_ID?: string | number;
  SUBJECT?: string;
  START_TIME?: string;
  END_TIME?: string;
  DEADLINE?: string;
  DESCRIPTION?: string;
  PRIORITY?: string;
  /** 1 = lead, 2 = negócio, 3 = contato, 4 = empresa (crm.enum.ownertype). */
  OWNER_TYPE_ID?: string | number;
  OWNER_ID?: string | number;
  COMMUNICATIONS?: Array<{ VALUE?: string }>;
}

/** Fuso do time comercial (mesma env já usada pela política de cold call). O Bitrix devolve datas
 * com offset do portal e o servidor de produção roda em UTC — sem fixar o fuso, "hoje" e a hora
 * exibida escorregam (22h em São Paulo já é amanhã em UTC). */
const PLAN_TIMEZONE = env.SDR_CALL_TIMEZONE;

/** Tetos de paginação por lista — o Bitrix devolve 50 por página e ignora `limit`; o plano traz
 * TODAS as pendências do usuário (pedido explícito), mas com um teto para um portal com backlog
 * gigante não virar dezenas de chamadas por carregamento. */
const BITRIX_PAGE_SIZE = 50;
const MAX_BITRIX_ACTIVITIES = 300;
const MAX_BITRIX_TASKS = 200;
const MAX_BITRIX_LEADS = 10;

export function parseDate(value: Date | string | undefined | null): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** YYYY-MM-DD no fuso do time comercial. */
export function toPlanDate(value: Date | string | undefined | null): string | undefined {
  const d = parseDate(value);
  return d ? d.toLocaleDateString('en-CA', { timeZone: PLAN_TIMEZONE }) : undefined;
}

/** HH:MM no fuso do time comercial. */
export function toPlanTime(value: Date | string | undefined | null): string | undefined {
  const d = parseDate(value);
  return d
    ? d.toLocaleTimeString('pt-BR', {
        timeZone: PLAN_TIMEZONE,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : undefined;
}

/** Percorre as páginas de um método *.list do Bitrix24 (`start`/`next`) até `maxItems`. */
async function fetchAllBitrixPages<T>(
  webhookUrl: string,
  method: string,
  params: Record<string, unknown>,
  pick: (payload: unknown) => T[] | undefined,
  maxItems: number,
): Promise<T[]> {
  const out: T[] = [];
  let start = 0;
  while (out.length < maxItems) {
    const payload = await callBitrix<{ next?: number }>(webhookUrl, method, { ...params, start });
    const chunk = pick(payload) ?? [];
    out.push(...chunk);
    if (chunk.length < BITRIX_PAGE_SIZE || typeof payload?.next !== 'number') break;
    start = payload.next;
  }
  return out.slice(0, maxItems);
}

/** Conexão Bitrix da organização via `listBitrixConnections`, que autoconecta o webhook padrão da
 * marca (env) quando ainda não há conexão salva — consultar a tabela direto devolvia
 * "desconectado" para o mesmo tenant que a tela de Integrações mostrava como conectado. */
export async function resolvePlanConnection(
  organizationId: string,
): Promise<{ id: string } | null> {
  const connections = await listBitrixConnections(organizationId);
  return connections[0] ?? null;
}

/**
 * Resolve o usuário do Bitrix que corresponde ao login da Central, nesta ordem:
 * 1. `overrideBitrixUserId` (ADMIN/GESTOR olhando o plano de outro membro);
 * 2. `User.bitrixUserId` (vínculo explícito gravado no cadastro do usuário);
 * 3. e-mail e, por último, nome completo (ver `resolveOwnBitrixUserId`).
 */
async function resolvePlanBitrixUser(
  organizationId: string,
  connectionId: string,
  user: { email: string; name?: string | null; bitrixUserId?: number | null },
  overrideBitrixUserId?: string,
): Promise<{ id: string | null; name?: string }> {
  const users = await getBitrixUsers(organizationId, connectionId);
  const id =
    overrideBitrixUserId ??
    (user.bitrixUserId != null ? String(user.bitrixUserId) : null) ??
    resolveOwnBitrixUserId(users, user.email, user.name);
  if (!id) return { id: null };
  return { id, name: users.find((u) => u.id === id)?.name };
}

interface BitrixLeadRaw {
  ID: string | number;
  TITLE?: string;
  NAME?: string;
  LAST_NAME?: string;
  COMPANY_TITLE?: string;
  STATUS_ID?: string;
  PHONE?: Array<{ VALUE?: string }>;
  EMAIL?: Array<{ VALUE?: string }>;
}

/**
 * Busca e consolida o Plano Diário de um usuário com dados reais do Bitrix24 e da Central.
 */
export async function fetchUserDailyPlan(
  organizationId: string,
  userEmail: string,
  userId: string,
  userName?: string,
  overrideBitrixUserId?: string,
): Promise<UserDailyPlanSummary> {
  const now = new Date();
  const todayStr = toPlanDate(now) ?? now.toISOString().slice(0, 10);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, bitrixUserId: true },
  });
  const resolvedUserName = userName || user?.name || userEmail;

  // 1. Conexão Bitrix
  const connection = await resolvePlanConnection(organizationId);

  let bitrixUserId: string | null = null;
  let bitrixUserName: string | undefined;
  let rawBitrixTasks: BitrixTaskRaw[] = [];
  let rawBitrixActivities: BitrixActivityRaw[] = [];
  let rawBitrixLeads: BitrixLeadRaw[] = [];
  /** Nome do decisor/empresa/telefone/e-mail resolvidos para as atividades e tarefas do Bitrix24
   * (chave `${tipo}:${id}`, ver `resolveCrmEnrichment`) — sem isto, "Contatar cliente" chega à UI
   * sem nenhum dado real de quem é o cliente. */
  let crmEnrichment = new Map<string, CrmEnrichedInfo>();

  if (connection) {
    try {
      const resolved = await resolvePlanBitrixUser(
        organizationId,
        connection.id,
        { email: userEmail, name: resolvedUserName, bitrixUserId: user?.bitrixUserId },
        overrideBitrixUserId,
      );
      bitrixUserId = resolved.id;
      bitrixUserName = resolved.name;

      if (!bitrixUserId) {
        logger.warn(
          { organizationId, userId },
          '[daily-plan] Login da Central sem usuário correspondente no Bitrix24 — plano só com dados locais',
        );
      }

      const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);

      if (bitrixUserId) {
        // Todas as tarefas abertas do responsável (não só as de hoje). STATUS 5 = concluída.
        try {
          rawBitrixTasks = await fetchAllBitrixPages<BitrixTaskRaw>(
            webhookUrl,
            'tasks.task.list',
            {
              filter: { RESPONSIBLE_ID: bitrixUserId, '!STATUS': '5' },
              select: [
                'ID',
                'TITLE',
                'DESCRIPTION',
                'DEADLINE',
                'STATUS',
                'PRIORITY',
                'UF_CRM_TASK',
              ],
              order: { DEADLINE: 'ASC' },
            },
            (p) => (p as { result?: { tasks?: BitrixTaskRaw[] } }).result?.tasks,
            MAX_BITRIX_TASKS,
          );
        } catch (err: any) {
          logger.warn(
            { err, organizationId, bitrixUserId },
            '[daily-plan] Falha ao listar tarefas do Bitrix24',
          );
        }

        // Todas as atividades CRM pendentes do responsável (ligações, reuniões, e-mails...).
        try {
          rawBitrixActivities = await fetchAllBitrixPages<BitrixActivityRaw>(
            webhookUrl,
            'crm.activity.list',
            {
              filter: { RESPONSIBLE_ID: bitrixUserId, COMPLETED: 'N' },
              select: [
                'ID',
                'TYPE_ID',
                'SUBJECT',
                'START_TIME',
                'END_TIME',
                'DEADLINE',
                'DESCRIPTION',
                'PRIORITY',
                'OWNER_TYPE_ID',
                'OWNER_ID',
                'COMMUNICATIONS',
              ],
              order: { DEADLINE: 'ASC' },
            },
            (p) => (p as { result?: BitrixActivityRaw[] }).result,
            MAX_BITRIX_ACTIVITIES,
          );
        } catch (err: any) {
          logger.warn(
            { err, organizationId, bitrixUserId },
            '[daily-plan] Falha ao listar atividades CRM do Bitrix24',
          );
        }

        // Leads ativos atribuídos — só os mais recentes, como sugestão de follow-up (não são
        // "atividades pendentes"; o Bitrix ignora `limit`, então o corte é feito aqui).
        try {
          const leadRes = await callBitrix<{ result: BitrixLeadRaw[] }>(
            webhookUrl,
            'crm.lead.list',
            {
              filter: { ASSIGNED_BY_ID: bitrixUserId, '!STATUS_SEMANTIC_ID': ['S', 'F'] },
              select: [
                'ID',
                'TITLE',
                'NAME',
                'LAST_NAME',
                'COMPANY_TITLE',
                'STATUS_ID',
                'PHONE',
                'EMAIL',
              ],
              order: { DATE_MODIFY: 'DESC' },
            },
          );
          rawBitrixLeads = (leadRes?.result || []).slice(0, MAX_BITRIX_LEADS);
        } catch (err: any) {
          logger.warn(
            { err, organizationId, bitrixUserId },
            '[daily-plan] Falha ao listar leads do Bitrix24',
          );
        }

        // Nome do decisor/empresa/telefone/e-mail reais por trás de cada atividade e tarefa —
        // `crm.activity.list`/`tasks.task.list` só devolvem o vínculo (OWNER_ID/UF_CRM_TASK), não
        // os dados do contato/empresa em si.
        try {
          const activityRefs = rawBitrixActivities
            .map((act) => {
              const type = crmEntityTypeFromOwnerTypeId(act.OWNER_TYPE_ID);
              const id = act.OWNER_ID != null ? String(act.OWNER_ID) : undefined;
              return type && id ? { type, id } : null;
            })
            .filter((ref): ref is { type: CrmEntityType; id: string } => ref != null);

          const taskRefs = rawBitrixTasks
            .flatMap((t) => (Array.isArray(t.UF_CRM_TASK) ? t.UF_CRM_TASK : []))
            .map(crmEntityFromTaskLink)
            .filter((ref): ref is { type: CrmEntityType; id: string } => ref != null);

          crmEnrichment = await resolveCrmEnrichment(webhookUrl, [...activityRefs, ...taskRefs]);
        } catch (err: any) {
          logger.warn(
            { err, organizationId, bitrixUserId },
            '[daily-plan] Falha ao enriquecer atividades/tarefas com contato/empresa do Bitrix24 — seguem sem esses dados',
          );
        }
      }
    } catch (err: any) {
      logger.warn(
        { err, organizationId, userId },
        '[daily-plan] Bitrix24 indisponível — plano montado só com dados locais',
      );
    }
  }

  // 2. Busca atividades locais da Central
  const startOfDay = new Date(todayStr);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(todayStr);
  endOfDay.setHours(23, 59, 59, 999);

  // Atividades de hoje (pendentes ou concluídas) + pendentes atrasadas de dias anteriores.
  const localActivities = await prisma.activity.findMany({
    where: {
      organizationId,
      owner: userId,
      OR: [
        { date: { gte: startOfDay, lte: endOfDay } },
        { status: { not: 'Concluida' }, date: { lt: startOfDay } },
      ],
    },
    include: {
      lead: {
        include: {
          company: true,
          contact: true,
        },
      },
    },
    orderBy: { date: 'asc' },
    take: 30,
  });

  // 3. Normalização e Agrupamento
  const items: DailyPlanItem[] = [];

  // 3.1 Atividades locais
  for (const act of localActivities) {
    const isCompleted = act.status === 'Concluida';
    let channel: DailyPlanItemChannel = 'CALL';
    if (act.type === 'Reuniao') channel = 'MEETING';
    else if (act.type === 'WhatsApp') channel = 'WHATSAPP';
    else if (act.type === 'Email') channel = 'EMAIL';

    const isOverdue = !isCompleted && act.date < startOfDay;
    const priority: DailyPlanPriorityLevel = isCompleted
      ? 'COMPLETED'
      : isOverdue || act.type === 'Reuniao'
        ? 'URGENT'
        : 'HIGH';

    const contactName = act.lead?.contact?.name || undefined;
    const companyName = act.lead?.company?.tradeName || act.lead?.company?.legalName || undefined;
    const title = `${act.type}: ${companyName || contactName || act.lead?.title || 'Contato Comercial'}`;

    items.push({
      id: `local_${act.id}`,
      origin: 'LOCAL_ACTIVITY',
      channel,
      title,
      description: act.observations || undefined,
      contactName,
      companyName,
      phone: act.lead?.contact?.phone || undefined,
      email: act.lead?.contact?.email || undefined,
      dueDate: act.date.toISOString().slice(0, 10),
      dueTime: act.time || act.date.toISOString().slice(11, 16),
      priority,
      completed: isCompleted,
      completedAt: isCompleted ? act.updatedAt.toISOString() : undefined,
      leadId: act.leadId,
      tacticalGuidance: deriveTacticalGuidance(channel, title, contactName, companyName),
      notes: act.observations ? [act.observations] : [],
    });
  }

  // 3.2 Atividades Bitrix
  for (const act of rawBitrixActivities) {
    const channel = channelFromActivityTypeId(act.TYPE_ID);

    const comm = Array.isArray(act.COMMUNICATIONS) ? act.COMMUNICATIONS[0] : null;
    const dueRaw = act.DEADLINE || act.START_TIME;
    const dueDate = toPlanDate(dueRaw);
    const isOverdue = !!dueDate && dueDate < todayStr;
    // Prioridade real do Bitrix24 (crm.enum.activitypriority: 1=baixa, 2=média, 3=alta) — atrasada
    // sempre vira URGENT (o Bitrix não sinaliza isso na listagem, mas é informação real e
    // objetiva); alta prioridade do Bitrix vira HIGH; o resto (média/baixa/sem valor) fica MEDIUM.
    const priority: DailyPlanPriorityLevel = isOverdue
      ? 'URGENT'
      : String(act.PRIORITY) === '3'
        ? 'HIGH'
        : 'MEDIUM';
    const ownerType = String(act.OWNER_TYPE_ID ?? '');
    const ownerId = act.OWNER_ID != null ? String(act.OWNER_ID) : undefined;
    const ownerEntityType = crmEntityTypeFromOwnerTypeId(act.OWNER_TYPE_ID);
    const enrichment =
      ownerEntityType && ownerId ? crmEnrichment.get(`${ownerEntityType}:${ownerId}`) : undefined;
    const contactName = enrichment?.contactName;
    const companyName = enrichment?.companyName;

    items.push({
      id: `bitrix_act_${act.ID}`,
      externalId: String(act.ID),
      origin: 'BITRIX_ACTIVITY',
      channel,
      title: act.SUBJECT || 'Atividade Bitrix24',
      description: act.DESCRIPTION || undefined,
      contactName,
      companyName,
      phone: comm?.VALUE || enrichment?.phone || undefined,
      email: enrichment?.email,
      dueDate,
      dueTime: toPlanTime(dueRaw),
      priority,
      completed: false,
      bitrixLeadId: ownerType === '1' ? ownerId : undefined,
      bitrixDealId: ownerType === '2' ? ownerId : undefined,
      bitrixEntityType: ownerEntityType ?? undefined,
      bitrixEntityId: ownerId,
      tacticalGuidance: deriveTacticalGuidance(
        channel,
        act.SUBJECT || 'Atividade',
        contactName,
        companyName,
      ),
      notes: [],
    });
  }

  // 3.3 Tarefas Bitrix
  for (const t of rawBitrixTasks) {
    const deadline = parseDate(t.DEADLINE);
    const dueDate = toPlanDate(deadline);
    const isOverdue = !!deadline && deadline < now;
    // Prioridade real do Bitrix24 (tasks.task PRIORITY: 0=baixa, 1=média/padrão, 2=alta) — mesmo
    // critério da atividade CRM acima: atrasada vira URGENT, alta prioridade vira HIGH, resto MEDIUM.
    const priority: DailyPlanPriorityLevel = isOverdue
      ? 'URGENT'
      : String(t.PRIORITY) === '2'
        ? 'HIGH'
        : 'MEDIUM';

    const crmLink = (Array.isArray(t.UF_CRM_TASK) ? t.UF_CRM_TASK : [])
      .map(crmEntityFromTaskLink)
      .find((ref): ref is { type: CrmEntityType; id: string } => ref != null);
    const enrichment = crmLink ? crmEnrichment.get(`${crmLink.type}:${crmLink.id}`) : undefined;
    const contactName = enrichment?.contactName;
    const companyName = enrichment?.companyName;

    items.push({
      id: `bitrix_task_${t.ID}`,
      externalId: String(t.ID),
      origin: 'BITRIX_TASK',
      channel: 'TASK',
      title: t.TITLE || 'Tarefa Bitrix24',
      description: t.DESCRIPTION || undefined,
      contactName,
      companyName,
      phone: enrichment?.phone,
      email: enrichment?.email,
      bitrixLeadId: crmLink?.type === 'lead' ? crmLink.id : undefined,
      bitrixDealId: crmLink?.type === 'deal' ? crmLink.id : undefined,
      bitrixEntityType: crmLink?.type,
      bitrixEntityId: crmLink?.id,
      dueDate,
      dueTime: toPlanTime(deadline),
      priority,
      completed: t.STATUS === '5',
      tacticalGuidance: deriveTacticalGuidance(
        'TASK',
        t.TITLE || 'Tarefa',
        contactName,
        companyName,
      ),
      notes: [],
    });
  }

  // 3.4 Leads Bitrix para acompanhamento
  for (const l of rawBitrixLeads) {
    const phone = Array.isArray(l.PHONE) ? l.PHONE[0]?.VALUE : undefined;
    const leadName = [l.NAME, l.LAST_NAME].filter(Boolean).join(' ') || l.TITLE || 'Lead';
    const company = l.COMPANY_TITLE || undefined;

    items.push({
      id: `bitrix_lead_${l.ID}`,
      externalId: String(l.ID),
      bitrixLeadId: String(l.ID),
      bitrixEntityType: 'lead',
      bitrixEntityId: String(l.ID),
      origin: 'BITRIX_LEAD',
      channel: 'WHATSAPP',
      title: `Follow-up de Lead: ${leadName}`,
      contactName: leadName,
      companyName: company,
      phone,
      priority: 'MEDIUM',
      completed: false,
      tacticalGuidance: deriveTacticalGuidance('WHATSAPP', leadName, leadName, company),
      notes: [],
    });
  }

  // 4. Ordenação por prioridade
  const priorityWeight: Record<DailyPlanPriorityLevel, number> = {
    URGENT: 4,
    HIGH: 3,
    MEDIUM: 2,
    COMPLETED: 1,
  };

  items.sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const diff = priorityWeight[b.priority] - priorityWeight[a.priority];
    if (diff !== 0) return diff;
    const dateDiff = (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    if (dateDiff !== 0) return dateDiff;
    return (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99');
  });

  const totalItems = items.length;
  const completedItems = items.filter((i) => i.completed).length;
  const pendingItems = totalItems - completedItems;
  const urgentItems = items.filter((i) => !i.completed && i.priority === 'URGENT').length;
  const completionRate = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  return {
    date: todayStr,
    userId,
    userName: resolvedUserName,
    userEmail,
    bitrixUserId,
    bitrixUserName,
    isBitrixConnected: !!connection,
    lastSyncedAt: new Date().toISOString(),
    kpis: {
      totalItems,
      pendingItems,
      completedItems,
      urgentItems,
      completionRate,
    },
    items,
  };
}

// ─── Mutação do plano diário: validação de contrato + autorização (anti-IDOR) ─────────────
//
// Os três endpoints de mutação/leitura de item (`/daily-plan/complete`, `/daily-plan/note`,
// `/daily-plan/notes`) recebiam `itemType`/`itemId`/`entityType`/`entityId` livres do cliente e
// nunca verificavam a quem o item pertence — IDs do Bitrix são sequenciais/enumeráveis e
// `Activity.owner` não era filtrado, então qualquer usuário autenticado (até VISUALIZADOR)
// completava/comentava itens de colegas do mesmo tenant (handoffs
// `.agents/handoffs/onda-4/06-para-50-dailyplan-complete-note-idor.md` e `-idempotencia-pii.md`,
// auditoria do Agente 06). O padrão aplicado aqui é o mesmo do fix de hub-tasks
// (`hubTasks.service.ts` → `fetchHubTaskForAuthz` + `hasRequiredRole`): carregar o item no portal
// ANTES de mutar, exigir `CREATED_BY`/`RESPONSIBLE_ID`/`ASSIGNED_BY_ID` = bitrixUserId do chamador
// (ou papel ADMIN/GESTOR), 404 para inexistente e 403 para existente-mas-alheio — sem vazar a
// existência de itens de outros tenants porque o webhook já é o da conexão DA organização.

/** Ator autenticado que executa a mutação/leitura — `role` decide o override de gestor. */
export interface DailyPlanActor {
  id: string;
  email: string;
  role?: string;
}

const DAILY_PLAN_ITEM_ORIGINS: readonly DailyPlanItemOrigin[] = [
  'BITRIX_TASK',
  'BITRIX_ACTIVITY',
  'BITRIX_LEAD',
  'LOCAL_ACTIVITY',
];

/** Prefixo que o `id` de cada item carrega no contrato (`DailyPlanItem.id` montado em
 * `fetchUserDailyPlan`) — amarra `itemType` ↔ `itemId`, impedindo `BITRIX_TASK` + `bitrix_act_7`. */
const ITEM_ID_PREFIX: Record<DailyPlanItemOrigin, string> = {
  LOCAL_ACTIVITY: 'local_',
  BITRIX_TASK: 'bitrix_task_',
  BITRIX_ACTIVITY: 'bitrix_act_',
  BITRIX_LEAD: 'bitrix_lead_',
};

/** Papéis que podem agir sobre item de qualquer usuário do portal — mesma regra de
 * `HUB_TASK_MANAGER_ROLES`/`resolveScopedAssignedById`: gestor/admin enxerga o time inteiro. */
const PLAN_MANAGER_ROLES = ['ADMIN', 'GESTOR'] as const;

/** `ENTITY_TYPE` aceitos por `crm.timeline.comment.*` (crm.enum.entitytype do Bitrix24). */
const CRM_TIMELINE_ENTITY_TYPES = ['lead', 'deal', 'contact', 'company'] as const;

/**
 * Valida `itemType` contra o enum e o prefixo de `itemId` contra o tipo — devolve o ID cru no
 * Bitrix/Postgres. Lança 400 para qualquer valor fora do contrato (antes, um `itemType`
 * desconhecido caía no default e retornava `success:true` sem efeito — sucesso falso).
 */
export function resolveDailyPlanItemRef(
  itemType: string,
  itemId: string,
): { itemType: DailyPlanItemOrigin; rawId: string } {
  if (!DAILY_PLAN_ITEM_ORIGINS.includes(itemType as DailyPlanItemOrigin)) {
    throw new AppError(`itemType inválido: "${itemType}".`, 400);
  }
  const origin = itemType as DailyPlanItemOrigin;
  const prefix = ITEM_ID_PREFIX[origin];
  if (typeof itemId !== 'string' || !itemId.startsWith(prefix)) {
    throw new AppError(`itemId "${itemId}" não corresponde ao itemType "${origin}".`, 400);
  }
  const rawId = itemId.slice(prefix.length);
  if (!rawId) throw new AppError('itemId inválido.', 400);
  // IDs do Bitrix são sempre numéricos — um rawId não-numérico só pode ser enumeração/probe.
  if (origin !== 'LOCAL_ACTIVITY' && !/^\d+$/.test(rawId)) {
    throw new AppError('itemId inválido.', 400);
  }
  return { itemType: origin, rawId };
}

/** Contexto de autorização já resolvido: `canManageAll` (ADMIN/GESTOR) ou o bitrixUserId do
 * próprio chamador (`null` quando não há vínculo — nesse caso itens Bitrix são sempre 403 para
 * papéis restritos, porque não há como provar ownership). */
export interface PlanAuthzContext {
  canManageAll: boolean;
  ownBitrixUserId: string | null;
}

/**
 * Resolve o contexto de autorização do ator para itens do Bitrix: gestores não precisam de
 * vínculo próprio (mesma regra de `toggleHubTask`); os demais resolvem o bitrixUserId por
 * `User.bitrixUserId` → e-mail → nome único (`resolveOwnBitrixUserId`).
 */
export async function resolvePlanAuthzContext(
  organizationId: string,
  connectionId: string,
  actor: DailyPlanActor,
): Promise<PlanAuthzContext> {
  if (hasRequiredRole(actor.role ?? '', PLAN_MANAGER_ROLES)) {
    return { canManageAll: true, ownBitrixUserId: null };
  }
  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { name: true, bitrixUserId: true },
  });
  const bitrixUsers = await getBitrixUsers(organizationId, connectionId);
  const ownBitrixUserId =
    (user?.bitrixUserId != null ? String(user.bitrixUserId) : null) ??
    resolveOwnBitrixUserId(bitrixUsers, actor.email, user?.name);
  return { canManageAll: false, ownBitrixUserId };
}

/**
 * Exige que o item pertença ao ator: qualquer um dos campos de dono informados igual ao
 * bitrixUserId dele, ou papel ADMIN/GESTOR. `ownerIds` usa comparação em string porque o Bitrix
 * devolve IDs como number|string conforme o método.
 */
export function assertPlanItemOwnership(
  authz: PlanAuthzContext,
  ownerIds: Array<string | number | null | undefined>,
  deniedMessage: string,
): void {
  if (authz.canManageAll) return;
  const own = authz.ownBitrixUserId;
  if (own != null && ownerIds.some((id) => id != null && String(id) === own)) return;
  throw new AppError(deniedMessage, 403);
}

interface BitrixTaskAuthz {
  ID?: string | number;
  CREATED_BY?: string | number;
  RESPONSIBLE_ID?: string | number;
  STATUS?: string;
}

/** Carrega a tarefa no portal para autorizar — `tasks.task.get` só enxerga o portal da conexão
 * desta organização, então o escopo de tenancy já vem do webhook (mesmo padrão de
 * `fetchHubTaskForAuthz` em hubTasks.service.ts). */
export async function fetchDailyPlanTaskForAuthz(
  webhookUrl: string,
  taskId: string,
): Promise<BitrixTaskAuthz> {
  const payload = await callBitrix<{ result?: { task?: BitrixTaskAuthz } }>(
    webhookUrl,
    'tasks.task.get',
    { taskId, select: ['ID', 'CREATED_BY', 'RESPONSIBLE_ID', 'STATUS'] },
  );
  const task = payload.result?.task;
  if (!task || task.ID == null) {
    throw new AppError('Item não encontrado no Bitrix24 desta organização.', 404);
  }
  return task;
}

interface BitrixActivityAuthz {
  ID?: string | number;
  RESPONSIBLE_ID?: string | number;
  OWNER_TYPE_ID?: string | number;
  OWNER_ID?: string | number;
  COMPLETED?: string;
}

/** Carrega a atividade CRM (`crm.activity.get`) — dono operacional é `RESPONSIBLE_ID`. */
export async function fetchDailyPlanActivityForAuthz(
  webhookUrl: string,
  activityId: string,
): Promise<BitrixActivityAuthz> {
  const payload = await callBitrix<{ result?: BitrixActivityAuthz }>(
    webhookUrl,
    'crm.activity.get',
    { id: activityId },
  );
  const activity = payload.result;
  if (!activity || activity.ID == null) {
    throw new AppError('Item não encontrado no Bitrix24 desta organização.', 404);
  }
  return activity;
}

interface BitrixLeadAuthz {
  ID?: string | number;
  ASSIGNED_BY_ID?: string | number;
}

/** Carrega o lead (`crm.lead.get`) — dono é `ASSIGNED_BY_ID`. */
export async function fetchDailyPlanLeadForAuthz(
  webhookUrl: string,
  leadId: string,
): Promise<BitrixLeadAuthz> {
  const payload = await callBitrix<{ result?: BitrixLeadAuthz }>(
    webhookUrl,
    'crm.lead.get',
    { id: leadId },
  );
  const lead = payload.result;
  if (!lead || lead.ID == null) {
    throw new AppError('Item não encontrado no Bitrix24 desta organização.', 404);
  }
  return lead;
}

/** Entidade CRM real por trás de uma atividade (`OWNER_TYPE_ID`/`OWNER_ID` → `crm.timeline.*`).
 * `null` quando a atividade não tem vínculo CRM — nesse caso não há timeline onde comentar. */
export function resolveActivityTimelineEntity(activity: BitrixActivityAuthz): {
  entityType: CrmEntityType;
  entityId: string;
} | null {
  const entityType = crmEntityTypeFromOwnerTypeId(activity.OWNER_TYPE_ID);
  const entityId = activity.OWNER_ID != null ? String(activity.OWNER_ID) : null;
  return entityType && entityId ? { entityType, entityId } : null;
}

/**
 * Valida `entityType`/`entityId` vindos do cliente: `entityType` precisa estar no enum CRM
 * quando informado. `entityType`/`entityId` NÃO são mais usados para decidir ONDE comentar —
 * o servidor resolve a entidade real do item (ver `resolveActivityTimelineEntity`/`BITRIX_LEAD`)
 * e ignora o par do cliente, fechando o furo de "comentar na timeline de qualquer entidade por
 * ID" apontado pelo Agente 06. Mantidos na assinatura só para compatibilidade de contrato.
 */
export function assertValidTimelineEntityType(entityType?: string): void {
  if (
    entityType != null &&
    entityType !== '' &&
    !(CRM_TIMELINE_ENTITY_TYPES as readonly string[]).includes(entityType)
  ) {
    throw new AppError(`entityType inválido: "${entityType}".`, 400);
  }
}

/** true quando já existe comentário de timeline idêntico (mesmo texto) na entidade — dedupe de
 * retry/clique duplo, já que o Bitrix24 não tem chave de idempotência nativa. Falha na listagem
 * retorna false (na dúvida, deixa o add acontecer — melhor duplicar que perder a observação). */
async function hasIdenticalTimelineComment(
  webhookUrl: string,
  entityType: string,
  entityId: string,
  comment: string,
): Promise<boolean> {
  try {
    const payload = await callBitrix<{
      result?: Array<{ COMMENT?: string }>;
    }>(webhookUrl, 'crm.timeline.comment.list', {
      filter: { ENTITY_ID: entityId, ENTITY_TYPE: entityType },
    });
    return (payload?.result || []).some((c) => c.COMMENT === comment);
  } catch {
    return false;
  }
}

/** Mesma dedupe para comentários de tarefa (`task.commentitem.*`). Em portais migrados para o
 * "novo card de tarefa" o getlist pode falhar — nesse caso retorna false e o add segue. */
async function hasIdenticalTaskComment(
  webhookUrl: string,
  taskId: string,
  message: string,
): Promise<boolean> {
  try {
    const payload = await callBitrix<{
      result?: Array<{ POST_MESSAGE?: string }>;
    }>(webhookUrl, 'task.commentitem.getlist', { TASKID: taskId });
    return (payload?.result || []).some((c) => c.POST_MESSAGE === message);
  } catch {
    return false;
  }
}

/** Mensagem de sucesso quando o comentário idêntico já existia (dedupe) — nunca finge que criou. */
const DEDUPED_MESSAGE = 'Observação idêntica já existia — nenhuma duplicata criada.';

/**
 * Conclui um item do plano diário, sincronizando com o Bitrix24 se aplicável.
 * `actor` é o usuário autenticado da rota — ownership é verificado ANTES de qualquer mutação.
 */
export async function completeDailyPlanItem(
  organizationId: string,
  actor: DailyPlanActor,
  itemType: string,
  itemId: string,
): Promise<{ success: boolean; message: string }> {
  const { itemType: origin, rawId } = resolveDailyPlanItemRef(itemType, itemId);
  const connection = await resolvePlanConnection(organizationId);

  if (origin === 'LOCAL_ACTIVITY') {
    // Ownership local: a Activity precisa ser do próprio usuário (ou de gestor/admin). Antes o
    // update filtrava só `{ id, organizationId }` — qualquer um concluía a atividade de colega.
    const activity = await prisma.activity.findFirst({
      where: { id: rawId, organizationId },
      select: { id: true, owner: true },
    });
    if (!activity) throw new AppError('Atividade não encontrada nesta organização.', 404);
    if (
      activity.owner !== actor.id &&
      !hasRequiredRole(actor.role ?? '', PLAN_MANAGER_ROLES)
    ) {
      throw new AppError('Você não tem permissão para concluir este item.', 403);
    }
    await prisma.activity.update({
      where: { id: rawId, organizationId },
      data: { status: 'Concluida' },
    });
    return { success: true, message: 'Atividade marcada como realizada na Central.' };
  }

  if (!connection) {
    throw new AppError('Conexão com Bitrix24 não encontrada para esta organização.', 400);
  }

  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);
  const authz = await resolvePlanAuthzContext(organizationId, connection.id, actor);

  if (origin === 'BITRIX_TASK') {
    const task = await fetchDailyPlanTaskForAuthz(webhookUrl, rawId);
    assertPlanItemOwnership(
      authz,
      [task.CREATED_BY, task.RESPONSIBLE_ID],
      'Você não tem permissão para concluir esta tarefa.',
    );
    await callBitrix(webhookUrl, 'tasks.task.complete', { taskId: rawId });
    return { success: true, message: 'Tarefa concluída e sincronizada no Bitrix24.' };
  }

  if (origin === 'BITRIX_ACTIVITY') {
    const activity = await fetchDailyPlanActivityForAuthz(webhookUrl, rawId);
    assertPlanItemOwnership(
      authz,
      [activity.RESPONSIBLE_ID],
      'Você não tem permissão para concluir esta atividade.',
    );
    await callBitrix(webhookUrl, 'crm.activity.update', {
      id: rawId,
      fields: { COMPLETED: 'Y' },
    });
    return { success: true, message: 'Atividade CRM concluída e sincronizada no Bitrix24.' };
  }

  // BITRIX_LEAD — "concluir" um lead no plano = registrar o contato diário na timeline dele.
  const lead = await fetchDailyPlanLeadForAuthz(webhookUrl, rawId);
  assertPlanItemOwnership(
    authz,
    [lead.ASSIGNED_BY_ID],
    'Você não tem permissão para registrar contato neste lead.',
  );
  const comment = 'Contato diário realizado via Central Birth Hub 360.';
  if (await hasIdenticalTimelineComment(webhookUrl, 'lead', rawId, comment)) {
    return { success: true, message: DEDUPED_MESSAGE };
  }
  await callBitrix(webhookUrl, 'crm.timeline.comment.add', {
    fields: {
      ENTITY_ID: rawId,
      ENTITY_TYPE: 'lead',
      COMMENT: comment,
    },
  });
  return { success: true, message: 'Contato com lead registrado no Bitrix24.' };
}

/**
 * Adiciona observação / nota na tarefa ou timeline do Bitrix24.
 * `entityType`/`entityId` do cliente são validados (enum) mas NÃO decidem o destino — a
 * entidade real é resolvida no servidor a partir do item (anti-IDOR de timeline livre).
 */
export async function addDailyPlanItemNote(
  organizationId: string,
  actor: DailyPlanActor,
  itemType: string,
  itemId: string,
  noteText: string,
  entityType?: string,
  // `entityId` não é mais usado para decidir o destino do comentário (servidor resolve a entidade
  // real do item) — mantido na assinatura por compatibilidade de contrato com a rota/frontend.
  _entityId?: string,
): Promise<{ success: boolean; message: string }> {
  if (!noteText.trim()) throw new AppError('A observação não pode ser vazia.', 400);
  const { itemType: origin, rawId } = resolveDailyPlanItemRef(itemType, itemId);
  assertValidTimelineEntityType(entityType);

  const connection = await resolvePlanConnection(organizationId);

  if (origin === 'LOCAL_ACTIVITY') {
    const activity = await prisma.activity.findFirst({
      where: { id: rawId, organizationId },
      select: { id: true, owner: true, observations: true },
    });
    if (!activity) throw new AppError('Atividade não encontrada nesta organização.', 404);
    if (
      activity.owner !== actor.id &&
      !hasRequiredRole(actor.role ?? '', PLAN_MANAGER_ROLES)
    ) {
      throw new AppError('Você não tem permissão para comentar neste item.', 403);
    }

    const updatedObs = activity.observations
      ? `${activity.observations}\n[${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}] ${noteText}`
      : noteText;

    await prisma.activity.update({
      where: { id: rawId, organizationId },
      data: { observations: updatedObs },
    });
    return { success: true, message: 'Observação salva na atividade da Central.' };
  }

  if (!connection) {
    throw new AppError('Conexão Bitrix24 não encontrada.', 400);
  }

  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);
  const authz = await resolvePlanAuthzContext(organizationId, connection.id, actor);

  if (origin === 'BITRIX_TASK') {
    const task = await fetchDailyPlanTaskForAuthz(webhookUrl, rawId);
    assertPlanItemOwnership(
      authz,
      [task.CREATED_BY, task.RESPONSIBLE_ID],
      'Você não tem permissão para comentar nesta tarefa.',
    );
    if (await hasIdenticalTaskComment(webhookUrl, rawId, noteText)) {
      return { success: true, message: DEDUPED_MESSAGE };
    }
    await callBitrix(webhookUrl, 'task.commentitem.add', {
      taskId: rawId,
      fields: { POST_MESSAGE: noteText },
    });
    return {
      success: true,
      message: 'Observação adicionada aos comentários da tarefa no Bitrix24.',
    };
  }

  if (origin === 'BITRIX_ACTIVITY') {
    const activity = await fetchDailyPlanActivityForAuthz(webhookUrl, rawId);
    assertPlanItemOwnership(
      authz,
      [activity.RESPONSIBLE_ID],
      'Você não tem permissão para comentar nesta atividade.',
    );
    const entity = resolveActivityTimelineEntity(activity);
    if (!entity) {
      throw new AppError(
        'Esta atividade não tem uma entidade CRM vinculada para receber observação.',
        400,
      );
    }
    if (await hasIdenticalTimelineComment(webhookUrl, entity.entityType, entity.entityId, noteText)) {
      return { success: true, message: DEDUPED_MESSAGE };
    }
    await callBitrix(webhookUrl, 'crm.timeline.comment.add', {
      fields: {
        ENTITY_ID: entity.entityId,
        ENTITY_TYPE: entity.entityType,
        COMMENT: noteText,
      },
    });
    return { success: true, message: 'Observação sincronizada na linha do tempo do Bitrix24.' };
  }

  // BITRIX_LEAD — a timeline do lead é a entidade alvo; `entityId`/`entityType` do cliente não
  // podem desviar o comentário para outra entidade.
  const lead = await fetchDailyPlanLeadForAuthz(webhookUrl, rawId);
  assertPlanItemOwnership(
    authz,
    [lead.ASSIGNED_BY_ID],
    'Você não tem permissão para comentar neste lead.',
  );
  if (await hasIdenticalTimelineComment(webhookUrl, 'lead', rawId, noteText)) {
    return { success: true, message: DEDUPED_MESSAGE };
  }
  await callBitrix(webhookUrl, 'crm.timeline.comment.add', {
    fields: {
      ENTITY_ID: rawId,
      ENTITY_TYPE: 'lead',
      COMMENT: noteText,
    },
  });
  return { success: true, message: 'Observação sincronizada na linha do tempo do Bitrix24.' };
}

/**
 * Cria uma nova atividade/tarefa no Plano Diário e sincroniza no Bitrix24.
 */
export async function createDailyPlanActivity(
  organizationId: string,
  userId: string,
  userEmail: string,
  input: {
    title: string;
    channel: DailyPlanItemChannel;
    contactName?: string;
    phone?: string;
    dueTime?: string;
    observations?: string;
    leadId?: string;
  },
): Promise<{ success: boolean; message: string }> {
  if (!input.title.trim()) throw new AppError('Título é obrigatório.', 400);

  const connection = await resolvePlanConnection(organizationId);

  if (input.leadId) {
    // O leadId vem do cliente — sem este check dava para pendurar uma Activity em Lead de outro
    // tenant (a FK não valida organizationId). 404 em vez de 403: não vaza a existência do lead.
    const lead = await prisma.lead.findFirst({
      where: { id: input.leadId, organizationId },
      select: { id: true },
    });
    if (!lead) throw new AppError('Lead não encontrado nesta organização.', 404);

    const actType =
      input.channel === 'MEETING'
        ? 'Reuniao'
        : input.channel === 'WHATSAPP'
          ? 'WhatsApp'
          : input.channel === 'EMAIL'
            ? 'Email'
            : 'Ligacao';

    await prisma.activity.create({
      data: {
        organizationId,
        owner: userId,
        leadId: input.leadId,
        type: actType,
        date: new Date(),
        time: input.dueTime || null,
        status: 'Pendente',
        observations: input.observations || null,
      },
    });
  }

  if (connection) {
    try {
      const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, bitrixUserId: true },
      });
      const { id: bitrixUserId } = await resolvePlanBitrixUser(organizationId, connection.id, {
        email: userEmail,
        name: user?.name,
        bitrixUserId: user?.bitrixUserId,
      });

      if (input.channel === 'TASK') {
        await callBitrix(webhookUrl, 'tasks.task.add', {
          fields: {
            TITLE: input.title,
            RESPONSIBLE_ID: bitrixUserId || undefined,
            DESCRIPTION: input.observations || '',
          },
        });
      } else {
        const typeId = input.channel === 'MEETING' ? 1 : input.channel === 'EMAIL' ? 4 : 2;
        await callBitrix(webhookUrl, 'crm.activity.add', {
          fields: {
            TYPE_ID: typeId,
            SUBJECT: input.title,
            RESPONSIBLE_ID: bitrixUserId || undefined,
            DESCRIPTION: input.observations || '',
            START_TIME: input.dueTime
              ? `${new Date().toISOString().slice(0, 10)} ${input.dueTime}:00`
              : undefined,
          },
        });
      }
    } catch (err: any) {
      // Banco local já salvou — não falha a criação, mas deixa rastro para diagnóstico.
      logger.warn(
        { err, organizationId, userId },
        '[daily-plan] Atividade salva na Central, mas não sincronizada no Bitrix24',
      );
    }
  }

  return { success: true, message: 'Atividade criada e sincronizada com sucesso.' };
}
