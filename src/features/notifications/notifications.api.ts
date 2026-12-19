import { api } from '../../lib/api.js';
import type { NotificationKind } from '../../shared/contracts/notification.contract.js';

export type { NotificationKind };

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  kind: NotificationKind;
  entity: string | null;
  entityId: string | null;
  /** `null` = aviso para toda a organização (broadcast) — só ADMIN/GESTOR pode excluir. */
  userId: string | null;
  readAt: string | null;
  createdAt: string;
  automation: { id: string; name: string } | null;
}

export type NotificationChannel = 'in_app' | 'email' | 'push';
export type NotificationDigestFrequency = 'imediato' | 'diario' | 'semanal' | 'desligado';

export interface NotificationPreference {
  channel: NotificationChannel;
  kind: NotificationKind | null;
  enabled: boolean;
  digest: NotificationDigestFrequency;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
}

export interface AlertOccurrence {
  id: string;
  dedupKey: string;
  alertname: string;
  entity: string;
  reason: string;
  severity: 'P0' | 'P1' | 'P2' | 'P3';
  state: 'aberta' | 'reconhecida' | 'resolvida';
  responsavel: string;
  firstSeenAt: string;
  lastSeenAt: string;
  repetitions: number;
  recurrenceCount: number;
  resolution: { at: string; by: string; note: string } | null;
  simulatedDispatches: { channel: string; destinatario: string; at: string; status: string }[];
}

export const notificationsApi = {
  alerts: () => api.get<{ occurrences: AlertOccurrence[] }>('/api/notifications/alerts'),
  ackAlert: (dedupKey: string) =>
    api.post<{ occurrence: AlertOccurrence }>('/api/notifications/alerts/ack', { dedupKey }),
  resolveAlert: (dedupKey: string, note?: string) =>
    api.post<{ occurrence: AlertOccurrence }>('/api/notifications/alerts/resolve', {
      dedupKey,
      note,
    }),
  preferences: () =>
    api.get<{ preferences: NotificationPreference[] }>('/api/notifications/preferences'),
  savePreference: (preference: NotificationPreference) =>
    api.put<{ preference: NotificationPreference }>('/api/notifications/preferences', preference),
  list: (onlyUnread: boolean, page: { limit?: number; offset?: number; kind?: string; q?: string } = {}) => {
    const params = new URLSearchParams();
    if (onlyUnread) params.set('unread', '1');
    if (page.limit) params.set('limit', String(page.limit));
    if (page.offset) params.set('offset', String(page.offset));
    if (page.kind) params.set('kind', page.kind);
    if (page.q) params.set('q', page.q);
    const qs = params.toString();
    return api.get<{ items: NotificationItem[]; unread: number }>(
      `/api/notifications${qs ? `?${qs}` : ''}`,
    );
  },
  markRead: (id: string) => api.post<{ id: string }>(`/api/notifications/${id}/read`),
  markAllRead: () => api.post<{ count: number }>('/api/notifications/read-all'),
  remove: (id: string) => api.delete<void>(`/api/notifications/${id}`),
};

/** "há 5 min", "há 2 h", "ontem" — mais legível que a data cheia numa lista de avisos. */
export function relativeTime(iso: string, now = new Date()): string {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);

  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;

  const hours = Math.floor(min / 60);
  if (hours < 24) return `há ${hours} h`;

  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 30) return `há ${days} dias`;

  return new Date(iso).toLocaleDateString('pt-BR');
}
