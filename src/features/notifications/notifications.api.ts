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

export const notificationsApi = {
  list: (onlyUnread: boolean, cursor?: string | null) => {
    const params = new URLSearchParams();
    if (onlyUnread) params.set('unread', '1');
    if (cursor) params.set('cursor', cursor);
    const qs = params.toString();
    return api.get<{ items: NotificationItem[]; unread: number }>(
      `/api/notifications${qs ? `?${qs}` : ''}`,
    );
  },
  unreadCount: () => api.get<{ unread: number }>('/api/notifications/unread-count'),
  markRead: (id: string) =>
    api.post<{ id: string }>(`/api/notifications/${encodeURIComponent(id)}/read`),
  markAllRead: () => api.post<{ count: number }>('/api/notifications/read-all'),
  remove: (id: string) => api.delete<void>(`/api/notifications/${encodeURIComponent(id)}`),
};

/** "há 5 min", "há 2 h", "ontem" — mais legível que a data cheia numa lista de avisos. */
export function relativeTime(iso: string, now = new Date()): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  const diffMs = now.getTime() - parsed.getTime();
  const min = Math.floor(diffMs / 60_000);

  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;

  const hours = Math.floor(min / 60);
  if (hours < 24) return `há ${hours} h`;

  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 30) return `há ${days} dias`;

  return parsed.toLocaleDateString('pt-BR');
}
