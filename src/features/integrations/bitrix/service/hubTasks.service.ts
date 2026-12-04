import { hasRequiredRole } from '../../../../lib/auth/authorization.js';
import { logger } from '../../../../lib/logger.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { callBitrix, getConnectionWebhookUrl } from './client.js';
import { listBitrixConnections } from './connections.js';
import { getBitrixUsers } from './deals.js';
import { type BitrixUserOption, resolveOwnBitrixUserId } from './userMapping.js';

export type { BitrixUserOption } from './userMapping.js';

/**
 * Widget "Tarefas pendentes" do Hub Executivo (`HubTaskWidget.tsx`) — pedido explícito do usuário:
 * "tudo tem que estar em sincronia com o Bitrix24". Antes disto, o widget só tinha 3 nomes fixos
 * (`ASSIGNEES`) e `useState` local sem nenhuma chamada de rede — marcar uma tarefa como concluída
 * ou delegar uma nova pra um colega parecia real (nome de responsável, checkbox), mas se perdia ao
 * recarregar a página. Aqui a tarefa É uma tarefa real do Bitrix24 (`tasks.task.*`), no mesmo
 * padrão já usado por `dailyPlan.service.ts` — nenhuma tabela nova no Postgres, o Bitrix é a fonte
 * de verdade.
 */
export interface HubTask {
  id: string;
  text: string;
  assigneeId: string;
  assigneeName: string;
  done: boolean;
}

interface HubTaskUserContext {
  id: string;
  email: string;
  name?: string | null;
  bitrixUserId?: number | null;
  /** Papel RBAC do usuário (User.role) — ADMIN/GESTOR contornam a checagem de posse
   * intra-portal no toggleHubTask (mesma hierarquia de requireRole/hasRequiredRole). */
  role?: string;
}

interface BitrixTaskRaw {
  ID: string | number;
  TITLE?: string;
  CREATED_BY?: string | number;
  RESPONSIBLE_ID?: string | number;
  STATUS?: string;
}

/** Tetos de listagem — este é um widget compacto (mostra só as mais recentes), não o Plano Diário
 * completo; sem isso, um gestor com centenas de tarefas delegadas ao longo do tempo pagaria uma
 * lista gigante a cada carregamento do Hub. */
const HUB_TASK_LIST_LIMIT = 30;

async function resolveConnection(organizationId: string): Promise<{ id: string }> {
  const connections = await listBitrixConnections(organizationId);
  // PEND-170 (fail-closed): antes pegava `connections[0]` — o portal mais antigo — e as tasks
  // do Hub iam para ele mesmo com vários portais conectados. Sem `connectionId` no contexto,
  // múltiplas conexões são ambíguas: recusa explícita em vez de gravar no portal errado.
  if (connections.length > 1) {
    throw new AppError(
      'Esta organização tem mais de uma conexão Bitrix24 — as tarefas do Hub não conseguem escolher o portal automaticamente. Desconecte as conexões excedentes ou aguarde a seleção de conexão por funcionalidade.',
      409,
    );
  }
  const connection = connections[0];
  if (!connection) {
    throw new AppError('Conexão com Bitrix24 não encontrada para esta organização.', 400);
  }
  return connection;
}

/** Resolve o usuário do Bitrix correspondente ao login da Central (mesma ordem de precedência de
 * `resolvePlanBitrixUser` em dailyPlan.service.ts: vínculo explícito, depois e-mail/nome). */
async function resolveCreatorBitrixUserId(
  organizationId: string,
  connectionId: string,
  user: HubTaskUserContext,
): Promise<string> {
  const bitrixUsers = await getBitrixUsers(organizationId, connectionId);
  const id =
    (user.bitrixUserId != null ? String(user.bitrixUserId) : null) ??
    resolveOwnBitrixUserId(bitrixUsers, user.email, user.name);
  if (!id) {
    throw new AppError(
      'Seu login não tem um usuário correspondente no Bitrix24 — peça para vincular seu e-mail/nome ao usuário certo antes de delegar tarefas.',
      400,
    );
  }
  return id;
}

/** Colegas para o seletor "Designar para" — usuários reais e ativos do Bitrix24, não mais os 3
 * nomes fixos hardcoded no componente. */
export async function listHubTaskAssignees(organizationId: string): Promise<BitrixUserOption[]> {
  const connection = await resolveConnection(organizationId);
  return getBitrixUsers(organizationId, connection.id);
}

export async function listHubTasks(
  organizationId: string,
  user: HubTaskUserContext,
): Promise<HubTask[]> {
  const connection = await resolveConnection(organizationId);
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);

  const [creatorId, assignees] = await Promise.all([
    resolveCreatorBitrixUserId(organizationId, connection.id, user),
    getBitrixUsers(organizationId, connection.id),
  ]);
  const nameById = new Map(assignees.map((a) => [a.id, a.name]));

  // O widget mostra "minhas tarefas" no sentido do portal: as que eu CRIEI (delegadas a
  // colegas) E as que foram delegadas PARA MIM (sou o RESPONSIBLE_ID). Antes só a primeira
  // consulta existia — tarefas recebidas de colegas não apareciam aqui.
  const listTasks = async (filter: Record<string, string>) => {
    const payload = await callBitrix<{ result?: { tasks?: BitrixTaskRaw[] } }>(
      webhookUrl,
      'tasks.task.list',
      {
        filter,
        select: ['ID', 'TITLE', 'CREATED_BY', 'RESPONSIBLE_ID', 'STATUS'],
        order: { ID: 'DESC' },
      },
    );
    return payload.result?.tasks ?? [];
  };

  let rawTasks: BitrixTaskRaw[];
  try {
    const [created, assigned] = await Promise.all([
      listTasks({ CREATED_BY: creatorId }),
      listTasks({ RESPONSIBLE_ID: creatorId }),
    ]);
    // Dedupe por ID: uma tarefa que criei E da qual sou responsável aparece nas duas
    // consultas — deve renderizar uma única vez.
    const byId = new Map<string, BitrixTaskRaw>();
    for (const t of [...created, ...assigned]) {
      const id = String(t.ID);
      if (!byId.has(id)) byId.set(id, t);
    }
    rawTasks = [...byId.values()]
      .sort((a, b) => Number(b.ID) - Number(a.ID))
      .slice(0, HUB_TASK_LIST_LIMIT);
  } catch (err: any) {
    logger.warn(
      { err, organizationId, creatorId },
      '[hub-tasks] Falha ao listar tarefas delegadas no Bitrix24',
    );
    throw err;
  }

  return rawTasks.map((t) => {
    const assigneeId = t.RESPONSIBLE_ID != null ? String(t.RESPONSIBLE_ID) : '';
    return {
      id: String(t.ID),
      text: t.TITLE || 'Tarefa sem título',
      assigneeId,
      assigneeName: nameById.get(assigneeId) || 'Responsável',
      done: t.STATUS === '5',
    };
  });
}

export async function createHubTask(
  organizationId: string,
  user: HubTaskUserContext,
  input: { text: string; assigneeId: string },
): Promise<HubTask[]> {
  const text = input.text.trim();
  if (!text) throw new AppError('Descrição da tarefa é obrigatória.', 400);
  if (!input.assigneeId) throw new AppError('Selecione quem vai receber a tarefa.', 400);

  const connection = await resolveConnection(organizationId);
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);
  const creatorId = await resolveCreatorBitrixUserId(organizationId, connection.id, user);

  await callBitrix(webhookUrl, 'tasks.task.add', {
    fields: {
      TITLE: text,
      RESPONSIBLE_ID: input.assigneeId,
      CREATED_BY: creatorId,
    },
  });

  // Sem o ID/shape exato que `tasks.task.add` devolveria (varia por escopo do webhook) — relista
  // do Bitrix para devolver o estado canônico, mesmo custo de uma segunda chamada mas sem
  // depender de um contrato de resposta não documentado neste portal.
  return listHubTasks(organizationId, user);
}

export async function toggleHubTask(
  organizationId: string,
  user: HubTaskUserContext,
  taskId: string,
  done: boolean,
): Promise<HubTask[]> {
  const connection = await resolveConnection(organizationId);
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connection.id);

  // ADMIN/GESTOR administram o portal inteiro — não precisam de usuário Bitrix próprio nem de
  // checagem de posse (mesma hierarquia de requireRole/hasRequiredRole). Demais papéis só
  // alternam tarefas que são deles: CREATED_BY ou RESPONSIBLE_ID igual ao próprio
  // bitrixUserId — antes disto qualquer usuário logado concluía/renovava QUALQUER tarefa do
  // portal pelo ID (IDOR intra-portal, handoffs 43→50 e 45→06).
  const isManager = hasRequiredRole(user.role ?? '', ['ADMIN', 'GESTOR']);
  const ownBitrixUserId = isManager
    ? null
    : await resolveCreatorBitrixUserId(organizationId, connection.id, user);

  const getPayload = await callBitrix<{ result?: { task?: BitrixTaskRaw } }>(
    webhookUrl,
    'tasks.task.get',
    { taskId },
  );
  const task = getPayload.result?.task;
  if (!task) {
    throw new AppError('Tarefa não encontrada no Bitrix24.', 404);
  }

  if (!isManager) {
    const creatorId = task.CREATED_BY != null ? String(task.CREATED_BY) : '';
    const responsibleId = task.RESPONSIBLE_ID != null ? String(task.RESPONSIBLE_ID) : '';
    if (creatorId !== ownBitrixUserId && responsibleId !== ownBitrixUserId) {
      throw new AppError('Você não tem permissão para alterar esta tarefa.', 403);
    }
  }

  if (done) {
    await callBitrix(webhookUrl, 'tasks.task.complete', { taskId });
  } else {
    await callBitrix(webhookUrl, 'tasks.task.renew', { taskId });
  }

  return listHubTasks(organizationId, user);
}
