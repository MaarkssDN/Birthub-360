import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listMock = vi.fn();

vi.mock('@/features/notifications/notifications.api.js', () => ({
  notificationsApi: { list: (...args: unknown[]) => listMock(...args) },
}));
vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { name: 'Ana' }, logout: vi.fn() }),
}));
vi.mock('@/contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }),
}));
vi.mock('@/components/layout/SyncIndicator.js', () => ({
  OfflineBadge: () => null,
  SyncIndicator: () => null,
}));
vi.mock('@/components/layout/AppBreadcrumbs.js', () => ({ AppBreadcrumbs: () => null }));

import { AppTopbar } from '@/components/layout/AppTopbar.js';

function renderTopbar() {
  return render(
    <MemoryRouter initialEntries={['/app/crm']}>
      <AppTopbar activeTab="crm" />
    </MemoryRouter>,
  );
}

describe('AppTopbar — contagem de notificações', () => {
  beforeEach(() => {
    listMock.mockReset();
  });

  it('anuncia a quantidade de não lidas quando a consulta funciona', async () => {
    listMock.mockResolvedValue({ unread: 3 });
    renderTopbar();
    await waitFor(() =>
      expect(screen.getByTestId('topbar-notifications')).toHaveAttribute(
        'aria-label',
        'Notificações — 3 não lidas',
      ),
    );
  });

  it('não finge "zero não lidas" quando a consulta falha', async () => {
    listMock.mockImplementation(async () => {
      throw new Error('rede');
    });
    renderTopbar();
    await waitFor(() =>
      expect(screen.getByTestId('topbar-notifications')).toHaveAttribute(
        'aria-label',
        'Notificações — não foi possível carregar a contagem',
      ),
    );
    expect(screen.getByTestId('topbar-notifications')).toHaveAttribute(
      'title',
      'Não foi possível carregar a contagem de notificações',
    );
  });
});
