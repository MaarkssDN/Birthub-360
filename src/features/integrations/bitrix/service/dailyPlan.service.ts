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
import {
  assertDailyPlanItemAccess,
  assertTimelineEntityType,
  type DailyPlanUserContext,
} from './dailyPlanAuthz.js';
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
  // PEND-170 (fail-closed): antes pegava `connections[0]` — o portal mais antigo — e o Plano
  // Diário lia/escrevia tasks nesse portal mesmo quando a organização tinha vários. Sem
  // `connectionId` no contexto do plano, múltiplas conexões tornam o destino ambíguo: recusa
  // explícita em vez de sincronizar com o portal errado.
  if (connections.length > 1) {
    throw new AppError(
      'Esta organização tem mais de uma conexão Bitrix24 — o Plano Diário não consegue escolher o portal automaticamente. Desconecte as conexões excedentes ou aguarde a seleção de conexão por funcionalidade.',
      409,
    );
  }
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
          { organizationId, userId, userEmail },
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

/** Prefixo que o frontend envia em `item.id` para cada origem do plano (ver montagem dos itens
 * acima: `local_...`, `bitrix_task_...`, `bitrix_act_...`, `bitrix_lead_...`). */
const DAILY_PLAN_ITEM_PREFIX: Record<DailyPlanItemOrigin, string> = {
  LOCAL_ACTIVITY: 'local_',
  BITRIX_TASK: 'bitrix_task_',
  BITRIX_ACTIVITY: 'bitrix_act_',
  BITRIX_LEAD: 'bitrix_lead_',
};

/**
 * Extrai o ID externo do `itemId` recebido, exigindo coerência com o `itemType`: um
 * `bitrix_lead_9` enviado como `BITRIX_TASK` não pode virar "task 9" (o strip antigo removia
 * qualquer prefixo conhecido, o que era uma porta de IDOR entre tipos de entidade).
 */
export function normalizeDailyPlanItemId(itemType: DailyPlanItemOrigin, itemId: string): string {
  const trimmed = itemId.trim();
  const expected = DAILY_PLAN_ITEM_PREFIX[itemType];
  if (expected && trimmed.startsWith(expected)) return trimmed.slice(expected.length);
  for (const [type, prefix] of Object.entries(DAILY_PLAN_ITEM_PREFIX)) {
    if (type !== itemType && trimmed.startsWith(prefix)) {
      throw new AppError('itemId não corresponde ao itemType informado.', 400);
    }
  }
  return trimmed;
}

/** Lê um campo de resposta do Bitrix tolerando variações de caixa/nome entre métodos
 * (`tasks.task.get` devolve camelCase, `crm.*.get` devolve UPPERCASE). */
function pickBitrixField(source: unknown, ...keys: string[]): string | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const rec = source as Record<string, unknown>;
  for (const key of keys) {
    const value = rec[key];
    if (value !== undefined && value !== null) return String(value);
  }
  return undefined;
}

/**
 * Confirma que a entidade Bitrix apontada por `rawId` pertence ao plano diário do sujeito —
 * ou seja, que o responsável/atribuído dela é o usuário Bitrix resolvido para quem está
 * autenticado (ou para o membro cujo plano um ADMIN/GESTOR está operando via override).
 *
 * Sem esta checagem, `POST /api/bitrix/daily-plan/complete` aceitava qualquer `itemId`
 * arbitrário e executava a mutação (`tasks.task.complete`, `crm.activity.update`,
 * `crm.timeline.comment.add`) em entidades de OUTROS usuários do mesmo portal — IDOR clássico.
 * Falha fechada: sem identidade Bitrix resolvida ou sem dono correspondente, nega com 404
 * (mesmo status de "não encontrado", para não virar oráculo de existência da entidade).
 */
async function assertBitrixItemBelongsToPlanUser(
  webhookUrl: string,
  itemType: DailyPlanItemOrigin,
  rawId: string,
  bitrixUserId: string,
): Promise<void> {
  const deny = (): never => {
    throw new AppError('Item não encontrado no seu plano diário.', 404);
  };

  if (itemType === 'BITRIX_TASK') {
    const res = await callBitrix<{
      result?: ({ task?: Record<string, unknown> } & Record<string, unknown>) | null;
    }>(webhookUrl, 'tasks.task.get', { taskId: rawId });
    const task = res?.result?.task ?? res?.result ?? null;
    const responsibleId = pickBitrixField(
      task,
      'responsibleId',
      'responsible_id',
      'RESPONSIBLE_ID',
    );
    if (!responsibleId || responsibleId !== bitrixUserId) deny();
    return;
  }

  if (itemType === 'BITRIX_ACTIVITY') {
    const res = await callBitrix<{ result?: Record<string, unknown> | null }>(
      webhookUrl,
      'crm.activity.get',
      { id: rawId },
    );
    const responsibleId = pickBitrixField(
      res?.result,
      'RESPONSIBLE_ID',
      'responsibleId',
      'responsible_id',
    );
    if (!responsibleId || responsibleId !== bitrixUserId) deny();
    return;
  }

  if (itemType === 'BITRIX_LEAD') {
    const res = await callBitrix<{ result?: Record<string, unknown> | null }>(
      webhookUrl,
      'crm.lead.get',
      { id: rawId },
    );
    const assignedById = pickBitrixField(res?.result, 'ASSIGNED_BY_ID', 'assignedById');
    if (!assignedById || assignedById !== bitrixUserId) deny();
    return;
  }
}

/**
 * Conclui um item do plano diário, sincronizando com o Bitrix24 se aplicável.
 *
 * Segurança (IDOR — correção POS4): antes de qualquer mutação, o item é validado contra o
 * plano do usuário autenticado — `LOCAL_ACTIVITY` precisa pertencer ao usuário (`owner`) na
 * organização; `BITRIX_*` precisa ter o usuário Bitrix do chamador como responsável/atribuído.
 * `options.overrideBitrixUserId` existe só para ADMIN/GESTOR operarem o plano de outro membro
 * (mesmo override já aceito por GET/POST /daily-plan), nunca para pular a checagem.
 */
export async function completeDailyPlanItem(
  organizationId: string,
  userId: string,
  itemType: DailyPlanItemOrigin,
  itemId: string,
  options?: { overrideBitrixUserId?: string },
): Promise<{ success: boolean; message: string }> {
  const rawId = normalizeDailyPlanItemId(itemType, itemId);

  if (itemType === 'LOCAL_ACTIVITY') {
    // O plano só lista atividades com `owner: userId` na organização — concluir item de outro
    // usuário do mesmo tenant (ou de outra org) é negado aqui, não só no update.
    const activity = await prisma.activity.findFirst({
      where: { id: rawId, organizationId, owner: userId },
      select: { id: true },
    });
    if (!activity) {
      throw new AppError('Item não encontrado no seu plano diário.', 404);
    }
    await prisma.activity.update({
      where: { id: rawId },
      data: { status: 'Concluida' },
    });
    return { success: true, message: 'Atividade marcada como realizada na Central.' };
  }

  const connection = await resolvePlanConnection(organizationId);
  if (!connection) {
    throw new AppError('Conexão com Bitrix24 não encontrada para esta organização.', 400);
  }

  // Resolve a identidade Bitrix do DONO do plano sendo operado (o próprio usuário, ou o membro
  // do override de ADMIN/GESTOR) — mesma ordem de fetchUserDailyPlan: vínculo explícito
  // (`User.bitrixUserId`) -> e-mail -> nome completo.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true, bitrixUserId: true },
  });
  if (!user?.email) {
    throw new AppError('Não foi possível identificar o usuário para validar o plano diário.', 403);
  }
  const { id: planBitrixUserId } = await resolvePlanBitrixUser(
    organizationId,
    connection.id,
    { email: user.email, name: user.name, bitrixUserId: user.bitrixUserId },
    options?.overrideBitrixUserId,
  );
  if (!planBitrixUserId) {
    throw new AppError(
      'Seu usuário não está vinculado a um usuário do Bitrix24 — não é possível concluir itens do plano diário.',
      403,
    );
  }

  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);

  // Validação de posse ANTES da mutação: a entidade precisa ter sido listada no plano deste
  // usuário (responsável da tarefa/atividade ou atribuído do lead).
  await assertBitrixItemBelongsToPlanUser(webhookUrl, itemType, rawId, planBitrixUserId);

  if (itemType === 'BITRIX_TASK') {
    await callBitrix(webhookUrl, 'tasks.task.complete', { taskId: rawId });
    return { success: true, message: 'Tarefa concluída e sincronizada no Bitrix24.' };
  }

  if (itemType === 'BITRIX_ACTIVITY') {
    await callBitrix(webhookUrl, 'crm.activity.update', {
      id: rawId,
      fields: { COMPLETED: 'Y' },
    });
    return { success: true, message: 'Atividade CRM concluída e sincronizada no Bitrix24.' };
  }

  if (itemType === 'BITRIX_LEAD') {
    await callBitrix(webhookUrl, 'crm.timeline.comment.add', {
      fields: {
        ENTITY_ID: rawId,
        ENTITY_TYPE: 'lead',
        COMMENT: 'Contato diário realizado via Central Birth Hub 360.',
      },
    });
    return { success: true, message: 'Contato com lead registrado no Bitrix24.' };
  }

  return { success: true, message: 'Item concluído.' };
}

/**
 * Adiciona observação / nota na tarefa ou timeline do Bitrix24.
 */
export async function addDailyPlanItemNote(
  organizationId: string,
  user: DailyPlanUserContext,
  itemType: DailyPlanItemOrigin,
  itemId: string,
  noteText: string,
  /** `item.bitrixEntityType`/`bitrixEntityId` (ver `DailyPlanItem`) — entidade CRM real por trás
   * da atividade (lead/negócio/contato/empresa). Sem isso, uma atividade vinculada a negócio ou
   * empresa postaria o comentário em `ENTITY_TYPE: 'lead'` com o ID errado. */
  entityType?: string,
  entityId?: string,
): Promise<{ success: boolean; message: string }> {
  if (!noteText.trim()) throw new AppError('A observação não pode ser vazia.', 400);
  // entityType/entityId vêm do cliente e vão direto para crm.timeline.comment.* — allowlist
  // impede postar comentário em entidade arbitrária do portal (ver dailyPlanAuthz.ts).
  assertTimelineEntityType(entityType);
  const rawId = normalizeDailyPlanItemId(itemType, itemId);

  const connection = await resolvePlanConnection(organizationId);

  if (itemType === 'LOCAL_ACTIVITY') {
    // Mesmo critério estrito do POS4 em completeDailyPlanItem: a atividade só existe no plano
    // de quem é `owner` — anotar atividade de colega do mesmo tenant é negado aqui (404, sem
    // vazar existência), não só no update.
    const act = await prisma.activity.findFirst({
      where: { id: rawId, organizationId, owner: user.id },
      select: { id: true, observations: true },
    });
    if (!act) throw new AppError('Atividade local não encontrada.', 404);

    const updatedObs = act.observations
      ? `${act.observations}\n[${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}] ${noteText}`
      : noteText;

    await prisma.activity.update({
      where: { id: rawId },
      data: { observations: updatedObs },
    });
    return { success: true, message: 'Observação salva na atividade da Central.' };
  }

  if (!connection) {
    throw new AppError('Conexão Bitrix24 não encontrada.', 400);
  }

  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);

  // Mesma autorização do complete (IDOR intra-portal — ver dailyPlanAuthz.ts): nota/comentário
  // também é mutação, e itemId é enumerável. ADMIN/GESTOR passa direto; demais papéis precisam
  // ser responsável/criador do item no Bitrix.
  await assertDailyPlanItemAccess(
    organizationId,
    connection.id,
    webhookUrl,
    user,
    itemType,
    rawId,
  );

  if (itemType === 'BITRIX_TASK') {
    await callBitrix(webhookUrl, 'task.commentitem.add', {
      taskId: rawId,
      fields: { POST_MESSAGE: noteText },
    });
    return {
      success: true,
      message: 'Observação adicionada aos comentários da tarefa no Bitrix24.',
    };
  }

  if (itemType === 'BITRIX_ACTIVITY' || itemType === 'BITRIX_LEAD') {
    // BITRIX_LEAD: o item É o próprio lead — o comentário vai sempre para a timeline dele
    // (entityType/entityId do cliente são ignorados nesse caso; sem isso, um item autorizado
    // ainda poderia desviar o comentário para outra entidade do portal).
    const finalEntityType = itemType === 'BITRIX_LEAD' ? 'lead' : entityType || 'lead';
    const finalEntityId = itemType === 'BITRIX_LEAD' ? rawId : entityId || rawId;
    await callBitrix(webhookUrl, 'crm.timeline.comment.add', {
      fields: {
        ENTITY_ID: finalEntityId,
        ENTITY_TYPE: finalEntityType,
        COMMENT: noteText,
      },
    });
    return { success: true, message: 'Observação sincronizada na linha do tempo do Bitrix24.' };
  }

  return { success: true, message: 'Observação registrada.' };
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
    // Tenancy: o leadId vem do body do cliente — sem este filtro, uma Activity podia ser criada
    // apontando para Lead de OUTRA organização e o plano (`fetchUserDailyPlan` inclui
    // act.lead.contact/company) vazaria nome/telefone/e-mail do lead alheio na UI.
    const lead = await prisma.lead.findFirst({
      where: { id: input.leadId, organizationId, deletedAt: null },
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
