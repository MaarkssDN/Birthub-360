import { describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../../lib/api.js', () => ({ api: apiMock }));

import { notificationsApi, relativeTime } from './notifications.api.js';

describe('notificationsApi', () => {
  it('list monta query de não-lidas + cursor', async () => {
    apiMock.get.mockResolvedValue({ items: [], unread: 0 });
    await notificationsApi.list(true, 'n50');
    expect(apiMock.get).toHaveBeenCalledWith('/api/notifications?unread=1&cursor=n50');
  });

  it('unreadCount usa endpoint leve do sino', async () => {
    apiMock.get.mockResolvedValue({ unread: 3 });
    await expect(notificationsApi.unreadCount()).resolves.toEqual({ unread: 3 });
    expect(apiMock.get).toHaveBeenCalledWith('/api/notifications/unread-count');
  });

  it('relativeTime com data inválida retorna vazio', () => {
    expect(relativeTime('não-é-data')).toBe('');
  });
});
