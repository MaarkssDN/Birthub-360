import { ACTIVITY_TIME_ZONE } from './activityFormDate.js';
import { cleanActivityListFilter } from './activityListFilter.js';

/**
 * Snapshot cliente da lista de atividades (FIX-AGENDA-58): cards,
 * lembretes, templates e busca de lead chegavam crus além de filtro/
 * status (FIX-AGENDA-43) — data em variante virava "—", tipo/hora/dono
 * exibiam a variante, observação só-invisível renderizava em branco,
 * id em variante ia cru ao snooze/toggle/delete (404 fantasma), a
 * mesma atividade/lead nas duas grafias duplicava, template em
 * variante aplicava tipo fora do select/hora inválida/offset NaN e
 * título só-invisível vencia o fallback do rótulo do lead. NFKC dobra
 * fullwidth/NBSP e invisível sai; só-invisível vale ausente; texto
 * livre preserva a grafia sem invisível. Id só-invisível preserva a
 * grafia como identidade (não inventa id).
 */
function clean(value: unknown): string {
  return typeof value === 'string' ? (cleanActivityListFilter(value) ?? '') : '';
}
function cleanFree(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim() : '';
}
function cleanNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  const text = clean(value).replace(',', '.');
  return text ? Number(text) : Number.NaN;
}
function identity(raw: unknown, cleaned: string): string {
  return cleaned || (typeof raw === 'string' ? raw : '');
}
function dedupe<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (!k || seen.has(k)) return !k;
    seen.add(k);
    return true;
  });
}

export interface ActivityListSnapshotLike {
  id: string;
  type: string;
  status: string;
  date: string;
  time?: string | null;
  owner: string;
  observations?: string | null;
  leadId: string;
  [key: string]: unknown;
}

export function normalizeActivityListSnapshot<T extends ActivityListSnapshotLike>(activity: T): T {
  return {
    ...activity,
    id: identity(activity.id, clean(activity.id)),
    type: clean(activity.type) || activity.type,
    status: clean(activity.status) || activity.status,
    date: clean(activity.date) || activity.date,
    time: clean(activity.time) || null,
    owner: clean(activity.owner),
    observations: cleanFree(activity.observations) || null,
    leadId: identity(activity.leadId, clean(activity.leadId)),
  };
}

export function normalizeActivityListSnapshots<T extends ActivityListSnapshotLike>(
  activities: T[],
): T[] {
  return dedupe(activities.map(normalizeActivityListSnapshot), (a) => clean(a.id));
}

export function activityListDateLabel(date: unknown): string {
  const cleaned = clean(date);
  if (!cleaned) return '—';
  const instant = new Date(cleaned);
  if (Number.isNaN(instant.getTime())) return '—';
  return instant.toLocaleDateString('pt-BR', {
    timeZone: ACTIVITY_TIME_ZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  });
}

export interface DueReminderSnapshotLike {
  activity: ActivityListSnapshotLike;
  dueAt: string;
  overdue: boolean | string;
  minutesUntilDue: number | string;
}

export function normalizeDueReminders<T extends DueReminderSnapshotLike>(reminders: T[]): T[] {
  return dedupe(
    reminders.map((r) => ({
      ...r,
      activity: normalizeActivityListSnapshot(r.activity),
      dueAt: clean(r.dueAt) || r.dueAt,
      overdue: r.overdue === true || clean(r.overdue) === 'true',
      minutesUntilDue: cleanNumber(r.minutesUntilDue),
    })),
    (r) => clean(r.activity.id),
  );
}

export interface FollowUpTemplateSnapshotLike {
  id: string;
  title: string;
  type: string;
  defaultTime: string;
  description: string;
  suggestedOffsetDays: number | string;
}

export function normalizeFollowUpTemplates<T extends FollowUpTemplateSnapshotLike>(
  templates: T[],
): T[] {
  return dedupe(
    templates.map((tpl) => {
      const offset = cleanNumber(tpl.suggestedOffsetDays);
      return {
        ...tpl,
        id: identity(tpl.id, clean(tpl.id)),
        title: clean(tpl.title) || 'Modelo sem título',
        type: clean(tpl.type) || tpl.type,
        defaultTime: clean(tpl.defaultTime),
        description: cleanFree(tpl.description),
        suggestedOffsetDays: Number.isFinite(offset) ? offset : 0,
      };
    }),
    (tpl) => clean(tpl.id),
  );
}

export interface LeadSearchSnapshotLike {
  id: string;
  title?: string | null;
  company?: { tradeName?: string | null; legalName?: string | null } | null;
  [key: string]: unknown;
}

export function normalizeLeadSearchResults<T extends LeadSearchSnapshotLike>(leads: T[]): T[] {
  return dedupe(
    leads.map((lead) => ({
      ...lead,
      id: identity(lead.id, clean(lead.id)),
      title: clean(lead.title) || null,
      company: lead.company
        ? {
            ...lead.company,
            tradeName: clean(lead.company.tradeName) || null,
            legalName: clean(lead.company.legalName) || null,
          }
        : lead.company,
    })),
    (lead) => clean(lead.id),
  );
}

export function activityLeadLabel(lead: LeadSearchSnapshotLike): string {
  const title = clean(lead.title) || 'Negócio sem título';
  const company = clean(lead.company?.tradeName) || clean(lead.company?.legalName);
  return [title, company].filter(Boolean).join(' — ');
}
