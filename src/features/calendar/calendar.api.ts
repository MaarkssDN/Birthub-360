import { api } from '../../lib/api.js';
import type { ActivityStatus, ActivityType } from '../../lib/zod.js';
import {
  cleanCalendarDate,
  cleanCalendarLabel,
  cleanCalendarObservations,
} from './calendar.util.js';

export type { ActivityStatus, ActivityType };

export interface CalendarActivity {
  id: string;
  type: ActivityType;
  owner: string;
  date: string;
  time: string | null;
  status: ActivityStatus;
  observations: string | null;
  leadId: string;
  lead?: {
    id: string;
    company?: { tradeName?: string | null; legalName?: string | null } | null;
    contact?: { name?: string | null } | null;
  } | null;
}

export const ACTIVITY_STATUSES: ActivityStatus[] = [
  'Pendente',
  'Em andamento',
  'Concluída',
  'Cancelada',
];

/**
 * Snapshot legado/importado com artefato de cópia (FIX-AGENDA-56): além dos
 * rótulos (FIX-AGENDA-48), id/data/lead em largura total/invisível seguiam
 * crus — data virava Invalid Date na grade/detalhe, a mesma atividade nas
 * duas grafias duplicava e id em variante ia cru na URL do update (404
 * fantasma ao arrastar/concluir). Normaliza na carga; só-invisível vale
 * ausente (id só-invisível preserva a grafia como identidade).
 */
export function normalizeCalendarActivitySnapshot(activity: CalendarActivity): CalendarActivity {
  const lead = activity.lead;
  return {
    ...activity,
    id: cleanCalendarLabel(activity.id) || activity.id,
    type: (cleanCalendarLabel(activity.type) || activity.type) as ActivityType,
    owner: cleanCalendarLabel(activity.owner),
    date: cleanCalendarDate(activity.date),
    time: cleanCalendarLabel(activity.time) || null,
    status: (cleanCalendarLabel(activity.status) || activity.status) as ActivityStatus,
    observations: cleanCalendarObservations(activity.observations) || null,
    leadId: cleanCalendarLabel(activity.leadId) || activity.leadId,
    lead: lead
      ? {
          ...lead,
          id: cleanCalendarLabel(lead.id) || lead.id,
          company: lead.company
            ? {
                ...lead.company,
                tradeName: cleanCalendarLabel(lead.company.tradeName) || null,
                legalName: cleanCalendarLabel(lead.company.legalName) || null,
              }
            : lead.company,
          contact: lead.contact
            ? { ...lead.contact, name: cleanCalendarLabel(lead.contact.name) || null }
            : lead.contact,
        }
      : lead,
  };
}

export function normalizeCalendarActivitiesSnapshot(
  activities: CalendarActivity[],
): CalendarActivity[] {
  const seen = new Set<string>();
  const normalized: CalendarActivity[] = [];
  for (const activity of activities) {
    const clean = normalizeCalendarActivitySnapshot(activity);
    if (seen.has(clean.id)) continue;
    seen.add(clean.id);
    normalized.push(clean);
  }
  return normalized;
}

/** Patch do update limpo; campo só-invisível/inválido não vai ao servidor. */
export function normalizeCalendarActivityPatch(
  patch: Partial<Pick<CalendarActivity, 'date' | 'status'>>,
): Partial<Pick<CalendarActivity, 'date' | 'status'>> {
  const clean: Partial<Pick<CalendarActivity, 'date' | 'status'>> = {};
  const date = cleanCalendarDate(patch.date);
  if (date) clean.date = date;
  const status = cleanCalendarLabel(patch.status);
  if (status) clean.status = status as ActivityStatus;
  return clean;
}

export const calendarApi = {
  range: async (from: Date, to: Date) =>
    normalizeCalendarActivitiesSnapshot(
      await api.get<CalendarActivity[]>(
        `/api/activities?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
      ),
    ),

  /** Usado ao arrastar um card para outro dia e ao concluir/cancelar. */
  update: async (id: string, patch: Partial<Pick<CalendarActivity, 'date' | 'status'>>) => {
    const cleanId = cleanCalendarLabel(id);
    if (!cleanId) throw new Error('Atividade sem identificador válido.');
    return normalizeCalendarActivitySnapshot(
      await api.put<CalendarActivity>(
        `/api/activities/${encodeURIComponent(cleanId)}`,
        normalizeCalendarActivityPatch(patch),
      ),
    );
  },
};

/**
 * Rótulo curto do lead exibido no card: empresa, senão contato, senão o
 * fallback. Nome legado só-invisível é truthy e vencia o nome real
 * seguinte (FIX-AGENDA-48) — cada candidato é limpo antes do fallback.
 */
export function activitySubject(activity: CalendarActivity): string {
  const company = activity.lead?.company;
  return (
    cleanCalendarLabel(company?.tradeName) ||
    cleanCalendarLabel(company?.legalName) ||
    cleanCalendarLabel(activity.lead?.contact?.name) ||
    'Lead sem empresa'
  );
}
