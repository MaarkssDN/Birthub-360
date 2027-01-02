import type {
  MobileInboxThreadInput,
  MobilePipelineDealInput,
  MobileTaskInput,
} from '../parity/criticalScreens.js';

/**
 * N81 — Adaptadores payload real → view-model das telas compactas (31 Noa).
 *
 * Formatos conferidos nos clientes web reais (contrato da 80 Navi, #1565):
 * - pipeline: GET /api/leads → PaginatedResponse<Lead> `{ data, meta }`
 *   (src/lib/db.ts leadsDB.list; Lead em src/shared/types/crm.ts)
 * - tarefas: GET /api/activities → PaginatedResponse<Activity> `{ data, meta }`
 *   (activitiesDB.list; status em ACTIVITY_STATUS, src/lib/zod.ts)
 * - inbox: GET /api/whatsapp/conversations → WhatsAppConversationDto[]
 *   (useWhatsAppConversations)
 *
 * Honestidade (§25/§30): payload fora do formato lança erro explícito (a tela
 * mostra estado de erro, nunca lista vazia fabricada); valor ausente continua
 * null (não vira R$ 0); conversa sem contador de não-lidas não inventa badge;
 * espera só conta quando a última mensagem é recebida (inbound).
 */

type Record_ = Record<string, unknown>;

function isRecord(value: unknown): value is Record_ {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function epochMs(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** Aceita array direto ou envelope paginado `{ data: [...] }` dos clientes web. */
function listFromPayload(payload: unknown, label: string): Record_[] {
  const list = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.data)
      ? payload.data
      : null;
  if (!list) {
    throw new Error(`Resposta inesperada ao carregar ${label}. Tente novamente.`);
  }
  return list.filter(isRecord);
}

/* Pipeline — GET /api/leads ------------------------------------------ */

export function adaptPipelinePayload(payload: unknown): MobilePipelineDealInput[] {
  return listFromPayload(payload, 'o pipeline')
    .filter((lead) => text(lead.id) !== null)
    .map((lead) => {
      const company = isRecord(lead.company) ? lead.company : null;
      const contact = isRecord(lead.contact) ? lead.contact : null;
      const status = text(lead.status);
      const amount =
        typeof lead.amount === 'number' && Number.isFinite(lead.amount) ? lead.amount : null;
      return {
        id: text(lead.id) as string,
        title:
          text(lead.title) ??
          text(company?.tradeName) ??
          text(company?.legalName) ??
          text(contact?.name) ??
          'Negócio sem título',
        company: text(company?.tradeName) ?? text(company?.legalName),
        stageId: text(lead.pipelineStageId) ?? status ?? 'sem-etapa',
        stageLabel: text(lead.bitrixStageLabel) ?? status ?? 'Sem etapa',
        valueBrl: amount,
        lastInteractionAt: epochMs(lead.lastInteraction),
      };
    });
}

/* Tarefas — GET /api/activities -------------------------------------- */

const DONE_ACTIVITY_STATUSES = new Set(['concluída', 'concluida', 'cancelada', 'done', 'completed']);

export function adaptTasksPayload(payload: unknown): MobileTaskInput[] {
  return listFromPayload(payload, 'as tarefas')
    .filter((activity) => text(activity.id) !== null)
    .map((activity) => {
      const lead = isRecord(activity.lead) ? activity.lead : null;
      const leadCompany = lead && isRecord(lead.company) ? lead.company : null;
      const status = text(activity.status)?.toLowerCase() ?? '';
      // Activity.date pode vir só com a data e o horário em Activity.time.
      const dateText = text(activity.date);
      const timeText = text(activity.time);
      const dueAt =
        dateText && timeText && /^\d{4}-\d{2}-\d{2}$/.test(dateText)
          ? `${dateText}T${timeText}`
          : dateText;
      return {
        id: text(activity.id) as string,
        title: text(activity.observations) ?? text(activity.type) ?? 'Tarefa sem descrição',
        dueAt,
        done: DONE_ACTIVITY_STATUSES.has(status),
        leadName:
          text(lead?.title) ?? text(leadCompany?.tradeName) ?? text(leadCompany?.legalName),
      };
    });
}

/* Inbox — GET /api/whatsapp/conversations ---------------------------- */

export function adaptInboxPayload(payload: unknown): MobileInboxThreadInput[] {
  return listFromPayload(payload, 'a caixa de entrada')
    .filter((thread) => text(thread.contactId) !== null || text(thread.phoneE164) !== null)
    .map((thread) => {
      const inbound = text(thread.lastMessageDirection) === 'inbound';
      return {
        id: (text(thread.contactId) ?? text(thread.phoneE164)) as string,
        contactName: text(thread.contactName) ?? 'Contato sem nome',
        channel: 'whatsapp',
        preview: text(thread.lastMessageBody),
        // O DTO real não traz contador de não-lidas: null = sem badge inventado.
        unreadCount: null,
        // Espera só existe se a última mensagem aguarda resposta (inbound).
        waitingSince: inbound ? epochMs(thread.lastMessageAt) : null,
      };
    });
}
