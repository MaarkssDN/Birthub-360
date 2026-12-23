import type { Lead } from '../../../types/index.js';
import { cleanKanbanLeadCopyText } from './kanbanLeadCopy.js';

/**
 * FIX-PIPELINES-57: as seções Notas e Bitrix do drawer exibiam cru o snapshot
 * recebido — nota com id em variante duplicava nas duas grafias, conteúdo
 * só-invisível renderizava em branco como presente, `createdAt` em variante
 * virava "Invalid Date" e rascunho só-invisível habilitava o envio (o `trim()`
 * não remove zero-width); no Bitrix, id só-invisível (truthy) fingia
 * "Sincronizado", id em variante exibia a variante, `bitrixSyncedAt` em
 * variante virava "Invalid Date" e erro só-invisível abria caixa vazia.
 * Id/data/erro casam a forma limpa (NFKC dobra fullwidth/NBSP, zero-width/BOM/
 * hífen suave removidos); só-invisível vale como ausente, sem inventar valor.
 * Texto livre da nota preserva a grafia, perdendo só o invisível.
 */
export const cleanLeadDrawerSectionsCopyText = cleanKanbanLeadCopyText;

function cleanOptional(value: unknown): string | null {
  return typeof value === 'string' ? cleanLeadDrawerSectionsCopyText(value) || null : null;
}

function cleanFreeText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const stripped = value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '');
  return cleanLeadDrawerSectionsCopyText(stripped) ? stripped : null;
}

export interface LeadDrawerNote {
  id: string;
  content: string;
  createdAt: unknown;
}

export function normalizeLeadNotes(notes: Lead['internalNotes']): LeadDrawerNote[] {
  if (!Array.isArray(notes)) return [];
  const seen = new Set<string>();
  const normalized: LeadDrawerNote[] = [];
  for (const note of notes as unknown as Array<Record<string, unknown>>) {
    const content = cleanFreeText(note?.content);
    if (!content) continue;
    const id = cleanOptional(note?.id) ?? content;
    if (seen.has(id)) continue;
    seen.add(id);
    normalized.push({ id, content, createdAt: note?.createdAt });
  }
  return normalized;
}

export function leadNoteDraftIsEmpty(noteText: string): boolean {
  return !cleanLeadDrawerSectionsCopyText(noteText ?? '');
}

function parseCleanDate(value: unknown): Date | null {
  const raw =
    value instanceof Date ? value : typeof value === 'string' ? cleanOptional(value) : null;
  if (!raw) return null;
  const date = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function leadNoteDateLabel(value: unknown): string {
  const date = parseCleanDate(value);
  return date ? date.toLocaleString() : '—';
}

export interface LeadBitrixSyncState {
  syncedId: string | null;
  syncedAtLabel: string | null;
  syncError: string | null;
}

export function leadBitrixSyncState(lead: Lead): LeadBitrixSyncState {
  const raw = lead as unknown as Record<string, unknown>;
  const syncedAt = parseCleanDate(raw.bitrixSyncedAt);
  return {
    syncedId: cleanOptional(raw.bitrixLeadId) ?? cleanOptional(raw.bitrixDealId),
    syncedAtLabel: syncedAt ? syncedAt.toLocaleDateString('pt-BR') : null,
    syncError: cleanOptional(raw.bitrixSyncError),
  };
}
