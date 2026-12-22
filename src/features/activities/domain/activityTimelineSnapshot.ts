import { cleanActivityListFilter } from './activityListFilter.js';

/**
 * Snapshot cliente da timeline do lead (FIX-AGENDA-59): o componente
 * Timeline seguia cru além da lista de atividades (FIX-AGENDA-58) —
 * leadId em variante buscava fantasma, tipo em variante perdia
 * ícone/cor, descrição só-invisível renderizava em branco, createdAt
 * em variante virava "Invalid Date" e o mesmo evento nas duas
 * grafias duplicava. NFKC dobra fullwidth/NBSP e invisível sai;
 * só-invisível vale ausente; texto livre preserva a grafia sem
 * invisível. Id só-invisível preserva a grafia como identidade.
 */
function clean(value: unknown): string {
  return typeof value === 'string' ? (cleanActivityListFilter(value) ?? '') : '';
}
function cleanFree(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim() : '';
}

export function normalizeTimelineLeadId(leadId: unknown): string {
  return clean(leadId);
}

export interface TimelineEventSnapshotLike {
  id: string;
  type: string;
  description: string;
  createdAt: string;
  [key: string]: unknown;
}

export function normalizeTimelineEvents<T extends TimelineEventSnapshotLike>(events: T[]): T[] {
  const seen = new Set<string>();
  return events
    .map((event) => ({
      ...event,
      id: clean(event.id) || event.id,
      type: clean(event.type).toLowerCase(),
      description: cleanFree(event.description) || 'Evento sem descrição',
      createdAt: clean(event.createdAt) || event.createdAt,
    }))
    .filter((event) => {
      const key = clean(event.id);
      if (!key) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function timelineEventDateLabel(createdAt: unknown): string {
  const cleaned = clean(createdAt);
  if (!cleaned) return '—';
  const instant = new Date(cleaned);
  if (Number.isNaN(instant.getTime())) return '—';
  return instant.toLocaleString('pt-BR');
}
