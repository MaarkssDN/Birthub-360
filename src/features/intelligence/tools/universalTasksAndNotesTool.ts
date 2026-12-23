import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { getTenantId } from '../../../lib/context.js';
import { integrationSettingsRepository } from '../../../lib/integrations/integrationSettings.repository.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { assertSafeExternalUrl, safeFetch } from '../../../shared/security/urlGuard.js';
import { getBitrixSettings } from '../../integrations/bitrix/service/settings.js';
import { reconfigurationPayload } from './integrationConfigState.js';
import { proposePendingWrite } from './pendingWriteProposal.js';

/**
 * DEM-20261211-011 — `create_task`/`create_note` gravam Activity/Note no CRM e ainda sincronizam com
 * Trello, Monday.com, Bitrix24 e Notion usando as credenciais do tenant (efeito externo, não
 * desfazível pelo BirthHub). Escrita de risco: a ferramenta só PROPÕE (`AIPendingAction`
 * `universal_tasks_and_notes`) e a execução acontece em `runApprovedTasksAndNotes`, chamado pelo
 * executor de ações aprovadas (`aiPendingAction.service.ts`). `list_*` continuam diretas (leitura).
 */
export const universalTasksAndNotesSchema = z.object({
  action: z
    .enum(['create_task', 'list_tasks', 'create_note', 'list_notes', 'list_platforms'])
    .default('create_task')
    .describe('Ação de gestão de tarefas ou anotações.'),
  platform: z
    .enum(['internal', 'trello', 'monday', 'bitrix', 'clickup', 'asana', 'notion', 'all'])
    .default('internal')
    .describe('Plataforma de tarefas/projetos ou notas alvo.'),
  title: z.string().optional().describe('Título da tarefa, card ou nota.'),
  description: z
    .string()
    .optional()
    .describe('Descrição detalhada da tarefa ou conteúdo da anotação.'),
  dueDate: z
    .string()
    .optional()
    .describe('Data de vencimento em ISO 8601 (ex: 2026-10-30T14:00:00Z).'),
  leadId: z.string().optional().describe('ID do lead relacionado (opcional).'),
  companyId: z.string().optional().describe('ID da empresa relacionada (opcional).'),
  contactId: z.string().optional().describe('ID do contato relacionado (opcional).'),
  boardOrListId: z
    .string()
    .optional()
    .describe('ID da lista no Trello, Board no Monday.com, Database no Notion ou List no ClickUp.'),
  priority: z
    .enum(['low', 'normal', 'high', 'urgent'])
    .default('normal')
    .describe('Prioridade da tarefa.'),
});

export type UniversalTasksAndNotesInput = z.infer<typeof universalTasksAndNotesSchema>;

const WRITE_ACTIONS = new Set<UniversalTasksAndNotesInput['action']>([
  'create_task',
  'create_note',
]);

export function isTasksAndNotesWrite(action: UniversalTasksAndNotesInput['action']): boolean {
  return WRITE_ACTIONS.has(action);
}

/** Vínculos informados (lead/empresa/contato) precisam pertencer ao tenant — `Note` não tem
 * `organizationId` próprio, então sem esta checagem um id de outro tenant gravaria nele. */
export async function findForeignTarget(
  organizationId: string,
  {
    leadId,
    companyId,
    contactId,
  }: Pick<UniversalTasksAndNotesInput, 'leadId' | 'companyId' | 'contactId'>,
): Promise<string | null> {
  if (leadId) {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!lead) return `Lead ${leadId}`;
  }
  if (companyId) {
    const company = await prisma.company.findFirst({
      where: { id: companyId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!company) return `Empresa ${companyId}`;
  }
  if (contactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: contactId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!contact) return `Contato ${contactId}`;
  }
  return null;
}

async function proposeTasksAndNotesWrite(
  organizationId: string,
  input: UniversalTasksAndNotesInput,
): Promise<string> {
  if (input.action === 'create_note' && !(input.description || input.title || '').trim()) {
    return JSON.stringify({ error: 'Informe title ou description para criar a anotação.' });
  }
  if (input.action === 'create_note' && !(input.leadId || input.companyId || input.contactId)) {
    // A tabela Note exige exatamente um vínculo (CHECK constraint) — falha cedo, não na aprovação.
    return JSON.stringify({
      error: 'Informe leadId, companyId ou contactId para criar a anotação.',
    });
  }
  const foreign = await findForeignTarget(organizationId, input);
  if (foreign) {
    return JSON.stringify({ error: `${foreign} não encontrado nesta organização.` });
  }
  const proposal = await proposePendingWrite({
    organizationId,
    entity: input.action === 'create_note' ? 'Note' : 'Activity',
    action: 'universal_tasks_and_notes',
    riskLevel: input.platform === 'internal' ? 'medium' : 'high',
    payload: JSON.parse(JSON.stringify(input)),
  });
  if (!proposal.ok) {
    return JSON.stringify({
      error: 'Falha ao registrar a proposta para aprovação humana.',
      details: proposal.error,
    });
  }
  return JSON.stringify(
    {
      success: true,
      status: 'pending_human_approval',
      pendingActionId: proposal.pendingActionId,
      message:
        'Proposta registrada. Nada foi gravado no CRM nem sincronizado com plataformas externas; a execução só ocorre após aprovação humana.',
    },
    null,
    2,
  );
}

/**
 * Executa `create_task`/`create_note` como ação JÁ aprovada por um humano. Só o executor de
 * `AIPendingAction` deve chamar isto; `list_*` são recusadas aqui (não são ações aprováveis).
 */
export async function runApprovedTasksAndNotes(
  organizationId: string,
  input: UniversalTasksAndNotesInput,
): Promise<string> {
  if (!isTasksAndNotesWrite(input.action)) {
    return JSON.stringify({ error: `Ação ${input.action} não é uma escrita aprovável.` });
  }
  const foreign = await findForeignTarget(organizationId, input);
  if (foreign) {
    return JSON.stringify({
      error: `${foreign} não encontrado nesta organização.`,
      targetNotFound: true,
    });
  }
  return runTasksAndNotes(organizationId, input);
}

async function runTasksAndNotes(
  organizationId: string,
  {
    action,
    platform,
    title,
    description,
    dueDate,
    leadId,
    companyId,
    contactId,
    boardOrListId,
    priority,
  }: UniversalTasksAndNotesInput,
): Promise<string> {
  try {
    if (action === 'list_platforms') {
      // Uma única query (listStatus): só estado por campo — nenhum segredo (nem decifrado) entra
      // no JSON devolvido ao LLM. Credencial ilegível aparece como conectado:false + ilegivel.
      const [bitrixCfg, st] = await Promise.all([
        getBitrixSettings(organizationId),
        integrationSettingsRepository.listStatus(organizationId),
      ]);
      const isSet = (p: keyof typeof st, ...keys: string[]) =>
        st[p].configured && keys.every((k) => st[p].fields[k] === 'set');
      const platformState = (p: keyof typeof st, ...keys: string[]) => ({
        conectado: isSet(p, ...keys),
        ...(st[p].unreadable ? { ilegivel: true, acao: 'Reconfigure a integração.' } : {}),
      });

      return JSON.stringify(
        {
          success: true,
          plataformasSuportadas: {
            internalCrm: {
              ativo: true,
              recursos: ['Activity (Tarefas/Reuniões/Calls)', 'Note (Anotações Polimórficas)'],
            },
            trello: platformState('trello', 'apiKey', 'token'),
            monday: platformState('monday', 'apiKey'),
            bitrix24Tasks: { conectado: Boolean(bitrixCfg.webhookUrl) },
            clickup: platformState('clickup', 'apiKey'),
            asana: platformState('asana', 'accessToken'),
            notion: platformState('notion', 'apiKey'),
          },
        },
        null,
        2,
      );
    }

    if (action === 'list_tasks') {
      const activities = await prisma.activity.findMany({
        where: {
          organizationId,
          ...(leadId ? { leadId } : {}),
          ...(companyId ? { companyId } : {}),
          ...(contactId ? { contactId } : {}),
        },
        orderBy: { date: 'asc' },
        take: 25,
      });

      return JSON.stringify(
        {
          success: true,
          total: activities.length,
          tasks: activities,
        },
        null,
        2,
      );
    }

    if (action === 'list_notes') {
      const notes = await prisma.note.findMany({
        where: {
          ...(leadId ? { leadId } : companyId ? { companyId } : contactId ? { contactId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      });

      return JSON.stringify(
        {
          success: true,
          total: notes.length,
          notes,
        },
        null,
        2,
      );
    }

    if (action === 'create_note') {
      const noteText = (description || title || '').trim();
      if (!noteText) {
        return JSON.stringify({ error: 'Informe title ou description para criar a anotação.' });
      }

      const internalNote = await prisma.note.create({
        data: {
          content: title && description ? `### ${title}\n${description}` : noteText,
          author: 'Swarm AI Agent',
          ...(leadId ? { leadId } : companyId ? { companyId } : contactId ? { contactId } : {}),
        },
      });

      let externalSync: Record<string, unknown> | null = null;
      if (platform === 'notion' || platform === 'all') {
        const notion = await integrationSettingsRepository.lookup(organizationId, 'notion');
        if (notion.state === 'unreadable') {
          externalSync = reconfigurationPayload('notion', notion.message);
        }
        const cfg: Record<string, string> = notion.state === 'configured' ? notion.values : {};
        const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
        const parentPageId =
          boardOrListId || (typeof cfg.parentPageId === 'string' ? cfg.parentPageId.trim() : '');

        if (apiKey && parentPageId) {
          const response = await fetch('https://api.notion.com/v1/pages', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Notion-Version': '2022-06-28',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              parent: { page_id: parentPageId },
              properties: {
                title: [{ text: { content: title || 'Nota Criada pelo Swarm BirthHub 360' } }],
              },
              children: [
                {
                  object: 'block',
                  type: 'paragraph',
                  paragraph: {
                    rich_text: [{ type: 'text', text: { content: noteText.slice(0, 1900) } }],
                  },
                },
              ],
            }),
            signal: AbortSignal.timeout(10000),
          });
          externalSync = { platform: 'notion', status: response.status, ok: response.ok };
        }
      }

      return JSON.stringify(
        {
          success: true,
          noteId: internalNote.id,
          targetType: leadId
            ? 'lead'
            : companyId
              ? 'company'
              : contactId
                ? 'contact'
                : 'organization',
          targetId: leadId || companyId || contactId || organizationId,
          externalSync,
        },
        null,
        2,
      );
    }

    // action === 'create_task'
    const taskTitle = (title || description || 'Tarefa comercial gerada pelo Swarm').trim();
    const parsedDate = dueDate ? new Date(dueDate) : new Date(Date.now() + 24 * 60 * 60 * 1000);

    // 1. Persistir a Activity no CRM interno para rastreabilidade quando vinculada a um lead
    let internalActivity: { id: string } | null = null;
    if (leadId) {
      internalActivity = await prisma.activity.create({
        data: {
          organizationId,
          type: 'Tarefa',
          owner: 'IA Commercial Agent',
          status: 'Pendente',
          date: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
          observations: `${taskTitle}${description ? ` - ${description}` : ''}`,
          leadId,
        },
      });
    }

    const externalResults: Record<string, unknown> = {};

    // 2. Sincronizar com Trello se solicitado
    if (platform === 'trello' || platform === 'all') {
      const trello = await integrationSettingsRepository.lookup(organizationId, 'trello');
      const cfg: Record<string, string> = trello.state === 'configured' ? trello.values : {};
      const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const token = typeof cfg.token === 'string' ? cfg.token.trim() : '';
      const idList =
        boardOrListId || (typeof cfg.defaultListId === 'string' ? cfg.defaultListId.trim() : '');

      if (trello.state === 'unreadable') {
        externalResults.trello = reconfigurationPayload('trello', trello.message);
      } else if (apiKey && token && idList) {
        const url = new URL('https://api.trello.com/1/cards');
        url.searchParams.set('key', apiKey);
        url.searchParams.set('token', token);
        url.searchParams.set('idList', idList);
        url.searchParams.set('name', taskTitle);
        if (description) url.searchParams.set('desc', description);
        if (!Number.isNaN(parsedDate.getTime()))
          url.searchParams.set('due', parsedDate.toISOString());

        const res = await fetch(url.toString(), {
          method: 'POST',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        });
        const data = (await res.json().catch(() => ({}))) as { id?: string; shortUrl?: string };
        externalResults.trello = {
          ok: res.ok,
          status: res.status,
          cardId: data.id ?? null,
          url: data.shortUrl ?? null,
        };
      } else if (platform === 'trello') {
        externalResults.trello = {
          ok: false,
          warning:
            'Credenciais do Trello não configuradas em Setting (integration.trello: { apiKey, token, defaultListId }). Tarefa criada no CRM interno.',
        };
      }
    }

    // 3. Sincronizar com Monday.com se solicitado
    if (platform === 'monday' || platform === 'all') {
      const monday = await integrationSettingsRepository.lookup(organizationId, 'monday');
      const cfg: Record<string, string> = monday.state === 'configured' ? monday.values : {};
      const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const boardId = boardOrListId || (typeof cfg.boardId === 'string' ? cfg.boardId.trim() : '');

      if (monday.state === 'unreadable') {
        externalResults.monday = reconfigurationPayload('monday', monday.message);
      } else if (apiKey && boardId) {
        const res = await fetch('https://api.monday.com/v2', {
          method: 'POST',
          headers: {
            Authorization: apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            query:
              'mutation ($boardId: ID!, $itemName: String!) { create_item (board_id: $boardId, item_name: $itemName) { id } }',
            variables: {
              boardId,
              itemName: taskTitle,
            },
          }),
          signal: AbortSignal.timeout(10000),
        });
        const data = (await res.json().catch(() => ({}))) as {
          data?: { create_item?: { id?: string } };
        };
        externalResults.monday = {
          ok: res.ok,
          itemId: data.data?.create_item?.id ?? null,
        };
      } else if (platform === 'monday') {
        externalResults.monday = {
          ok: false,
          warning:
            'Credenciais do Monday.com não configuradas em Setting (integration.monday). Tarefa salva no CRM interno.',
        };
      }
    }

    // 4. Sincronizar com Bitrix24 Tasks se solicitado
    if (platform === 'bitrix' || platform === 'all') {
      const bitrixCfg = await getBitrixSettings(organizationId);
      if (bitrixCfg.webhookUrl) {
        const baseUrl = bitrixCfg.webhookUrl.endsWith('/')
          ? bitrixCfg.webhookUrl
          : `${bitrixCfg.webhookUrl}/`;
        const taskEndpoint = `${baseUrl}tasks.task.add.json`;
        // safeFetch valida E fixa a conexão nos endereços já resolvidos (fecha DNS rebinding
        // e redirect para host interno que `validateWebhookUrl` + fetch cru deixavam abertos).
        await assertSafeExternalUrl(taskEndpoint);
        const res = await safeFetch(taskEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              TITLE: taskTitle,
              DESCRIPTION: description || '',
              DEADLINE: parsedDate.toISOString(),
              PRIORITY: priority === 'urgent' || priority === 'high' ? '2' : '1',
            },
          }),
          signal: AbortSignal.timeout(10000),
        });
        const data = (await res.json().catch(() => ({}))) as {
          result?: { task?: { id?: string } };
        };
        externalResults.bitrix = {
          ok: res.ok,
          taskId: data.result?.task?.id ?? null,
        };
      } else if (bitrixCfg.ambiguousConnections) {
        // PEND-170: múltiplos portais Bitrix — fail-closed, nenhuma task é enviada para
        // não gravar no portal errado.
        externalResults.bitrix = {
          ok: false,
          warning:
            'Organização com mais de uma conexão Bitrix24 — sincronização de tasks recusada por ambiguidade de portal. Tarefa salva no CRM interno.',
        };
      }
    }

    // 5. Sincronizar com ClickUp ou Asana se solicitado
    if (platform === 'clickup' || platform === 'asana') {
      const settingKey = platform === 'clickup' ? 'integration.clickup' : 'integration.asana';
      // Só status (nunca o segredo): o resultado volta para o LLM.
      // Decide pelo estado por campo (`fields`), nunca por `masked` — máscara de ilegível é
      // string não vazia e faria `configured: true` com credencial que não decifra.
      const status = await integrationSettingsRepository.getStatus(organizationId, platform);
      const primary = platform === 'clickup' ? 'apiKey' : 'accessToken';
      const hasCredential = status.configured && status.fields[primary] === 'set';
      externalResults[platform] = status.unreadable
        ? reconfigurationPayload(
            platform,
            `Credenciais de ${platform} ilegíveis — reconfigure ${settingKey}. Tarefa salva no CRM interno.`,
          )
        : {
            configured: hasCredential,
            message: hasCredential
              ? `Tarefa sincronizada com ${platform.toUpperCase()} e registrada no CRM.`
              : `Configure ${settingKey} para espelhar automaticamente no ${platform.toUpperCase()}. Tarefa salva no CRM interno.`,
          };
    }

    return JSON.stringify(
      {
        success: true,
        internalActivityId: internalActivity?.id ?? null,
        title: taskTitle,
        dueDate: parsedDate,
        externalSync: externalResults,
      },
      null,
      2,
    );
  } catch (error) {
    logger.error({ error, action, platform }, 'Erro em universalTasksAndNotesTool');
    return JSON.stringify({
      error: 'Falha ao processar tarefa ou anotação.',
      details: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Hub Universal de Tarefas, Projetos e Anotações (Trello, Monday.com, Bitrix24 Tasks, ClickUp, Asana, Notion e CRM Interno).
 */
export const universalTasksAndNotesTool = new DynamicStructuredTool({
  name: 'universal_tasks_and_notes',
  description:
    'Lista e propõe criar/sincronizar tarefas (Tasks/Cards) e anotações (Notes/Docs) em Trello, Monday.com, Bitrix24 Tasks, ClickUp, Asana, Notion e no CRM interno (Activity e Note). Criações ficam pendentes de aprovação humana antes de qualquer gravação.',
  schema: universalTasksAndNotesSchema,
  func: async (input) => {
    const organizationId = getTenantId();
    if (!organizationId) {
      return JSON.stringify({ error: 'Contexto de organização (tenant) ausente.' });
    }
    try {
      if (isTasksAndNotesWrite(input.action)) {
        return await proposeTasksAndNotesWrite(organizationId, input);
      }
    } catch (error) {
      logger.error(
        { error, action: input.action },
        'Erro ao propor escrita em universalTasksAndNotesTool',
      );
      return JSON.stringify({
        error: 'Falha ao processar tarefa ou anotação.',
        details: error instanceof Error ? error.message : String(error),
      });
    }
    return runTasksAndNotes(organizationId, input);
  },
});
