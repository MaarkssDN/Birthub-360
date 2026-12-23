// @vitest-environment jsdom

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from './Sidebar.js';

const mockSetTheme = vi.fn();
const mockShowToast = vi.fn();
const mockLogout = vi.fn();

vi.mock('../../../lib/auth-client.js', () => ({
  authClient: {
    signOut: () => mockLogout(),
  },
}));

// Sidebar reads the real logged-in user (id/email/role/organizationId) from useSessionStore, which is
// populated from GET /api/auth/me by DashboardLayout — not from a client-writable cookie. Mock
// the store's selector-based API directly rather than a fabricated `user_info` cookie.
vi.mock('../store/useSessionStore.js', () => ({
  useSessionStore: (
    selector: (state: {
      user: { id: string; email: string; role: string; organizationId: string } | null;
      sessionStatus: string;
    }) => unknown,
  ) =>
    selector({
      user: { id: 'user-1', email: 'maria@teste.com', role: 'admin', organizationId: 'tenant-1' },
      sessionStatus: 'authenticated',
    }),
}));

vi.mock('./design-system/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'light', setTheme: mockSetTheme, resolvedTheme: 'light' }),
}));

vi.mock('./design-system/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./design-system/index.js')>();
  return {
    ...actual,
    useToast: () => ({ toasts: [], showToast: mockShowToast }),
  };
});

// NotificationCenter (Agente 12) owns its own fetch/open-close/state — isolate the Sidebar tree
// from it here and cover its real behavior in components/NotificationCenter/NotificationCenter.test.tsx.
vi.mock('./NotificationCenter/index.js', () => ({
  NotificationCenter: () => <div data-testid="notification-center-stub" />,
}));

function renderSidebar() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <Sidebar />
    </MemoryRouter>,
  );
}

describe('Sidebar', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ settings: {} }),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('renders without crashing and shows the main navigation items', () => {
    renderSidebar();

    // Desde 3505031f o "360" da marca é um <span> dentro do <h1>, então o texto fica dividido
    // entre nós e getByText('Birth Hub 360') não acha mais. O nome acessível do heading junta
    // o texto dos filhos e getByRole exige exatamente um match.
    expect(screen.getByRole('heading', { level: 1, name: /Birth Hub 360/ })).toBeInTheDocument();
    expect(screen.getByText('Agent Registry')).toBeInTheDocument();
    expect(screen.getByText('Voice Studio')).toBeInTheDocument();
    // Real session user from useSessionStore (GET /api/auth/me), not a fabricated fallback.
    expect(screen.getByText('maria@teste.com')).toBeInTheDocument();
    expect(screen.getByText('admin')).toBeInTheDocument();
  }, 60000);

  it('recents do servidor não são sobrescritos antes do GET inicial resolver', async () => {
    let resolveGet: (v: unknown) => void = () => undefined;
    const getPromise = new Promise((resolve) => {
      resolveGet = resolve;
    });
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? Promise.resolve({ ok: true, json: async () => ({}) })
        : getPromise,
    );
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();
    // Antes do GET resolver, nenhum PUT de recentRoutes pode sair.
    expect(
      fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT'),
    ).toHaveLength(0);
    resolveGet({
      ok: true,
      json: async () => ({ settings: { recentRoutes: ['/dashboard/agents'] } }),
    });
    await waitFor(() => {
      const put = fetchMock.mock.calls.find(
        ([, init]) => (init as RequestInit | undefined)?.method === 'PUT',
      );
      expect(put).toBeDefined();
      expect(JSON.parse((put![1] as RequestInit).body as string)).toEqual({
        settings: { recentRoutes: ['/dashboard', '/dashboard/agents'] },
      });
    });
  });

  it('settings com tipos inesperados não quebram a Sidebar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          settings: { favorites: 'não-array', recentRoutes: ['/dashboard/agents', '/dashboard/agents', '/dashboard/agents x', 42, '/DASHBOARD/agents', '/dashboard/agents?tab=x', '/dashboard/agents#x', '/dashboard/agents?tab=x', '/dashboard/agents', null] },
        }),
      }),
    );
    renderSidebar();
    expect(await screen.findByText('Agent Registry')).toBeInTheDocument();
  });

  it('favoritos duplicados do servidor aparecem uma única vez', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [' /dashboard/agents ', '/dashboard/agents', '/dashboard/agents'], recentRoutes: [] } }),
    }));
    renderSidebar();
    // Um na seção Favoritos e um no Workspace, sem duplicata.
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(2));
  });

  it('favorito fora do dashboard não entra na seção Favoritos', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: ['/dashboard/agents x', '', 'https://externo.example', '/DASHBOARD/agents', '/dashboardx', '/dashboard/agents#x', '/dashboard/agents?tab=x', `/dashboard/${'x'.repeat(200)}`, '/dashboard/agents'], recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(2));
  });

  it('favoritos acima do limite são cortados', async () => {
    const favorites = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes acima do limite são cortados', async () => {
    const recentRoutes = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos acima do limite com duplicado são cortados e deduplicados', async () => {
    const favorites = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents', '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes acima do limite com duplicado são cortados e deduplicados', async () => {
    const recentRoutes = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents', '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos muito acima do limite são cortados', async () => {
    const favorites = [...Array.from({ length: 120 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos limite 200 são cortados', async () => {
    const favorites = [...Array.from({ length: 200 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes muito acima do limite são cortados', async () => {
    const recentRoutes = [...Array.from({ length: 120 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes limite 200 são cortados', async () => {
    const recentRoutes = [...Array.from({ length: 200 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos limite 201 são cortados', async () => {
    const favorites = [...Array.from({ length: 201 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos limite 202 são cortados', async () => {
    const favorites = [...Array.from({ length: 202 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes limite 201 são cortados', async () => {
    const recentRoutes = [...Array.from({ length: 201 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos limite 203 são cortados', async () => {
    const favorites = [...Array.from({ length: 203 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes limite 202 são cortados', async () => {
    const recentRoutes = [...Array.from({ length: 202 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recents do servidor não são sobrescritos antes do GET inicial resolver', async () => {
    let resolveGet: (v: unknown) => void = () => undefined;
    const getPromise = new Promise((resolve) => {
      resolveGet = resolve;
    });
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? Promise.resolve({ ok: true, json: async () => ({}) })
        : getPromise,
    );
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();
    // Antes do GET resolver, nenhum PUT de recentRoutes pode sair.
    expect(
      fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT'),
    ).toHaveLength(0);
    resolveGet({
      ok: true,
      json: async () => ({ settings: { recentRoutes: ['/dashboard/agents'] } }),
    });
    await waitFor(() => {
      const put = fetchMock.mock.calls.find(
        ([, init]) => (init as RequestInit | undefined)?.method === 'PUT',
      );
      expect(put).toBeDefined();
      expect(JSON.parse((put![1] as RequestInit).body as string)).toEqual({
        settings: { recentRoutes: ['/dashboard', '/dashboard/agents'] },
      });
    });
  });

  it('settings com tipos inesperados não quebram a Sidebar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          settings: { favorites: 'não-array', recentRoutes: ['/dashboard/agents', '/dashboard/agents', '/dashboard/agents x', 42, '/DASHBOARD/agents', '/dashboard/agents?tab=x', '/dashboard/agents#x', '/dashboard/agents?tab=x', '/dashboard/agents', null] },
        }),
      }),
    );
    renderSidebar();
    expect(await screen.findByText('Agent Registry')).toBeInTheDocument();
  });

  it('favoritos duplicados do servidor aparecem uma única vez', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [' /dashboard/agents ', '/dashboard/agents', '/dashboard/agents'], recentRoutes: [] } }),
    }));
    renderSidebar();
    // Um na seção Favoritos e um no Workspace, sem duplicata.
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(2));
  });

  it('favorito fora do dashboard não entra na seção Favoritos', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: ['/dashboard/agents x', '', 'https://externo.example', '/DASHBOARD/agents', '/dashboardx', '/dashboard/agents#x', '/dashboard/agents?tab=x', `/dashboard/${'x'.repeat(200)}`, '/dashboard/agents'], recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(2));
  });

  it('favoritos acima do limite são cortados', async () => {
    const favorites = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes acima do limite são cortados', async () => {
    const recentRoutes = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('favoritos acima do limite com duplicado são cortados e deduplicados', async () => {
    const favorites = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents', '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites, recentRoutes: [] } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('recentes acima do limite com duplicado são cortados e deduplicados', async () => {
    const recentRoutes = [...Array.from({ length: 60 }, (_, i) => `/dashboard/x${i}`), '/dashboard/agents', '/dashboard/agents'];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ settings: { favorites: [], recentRoutes } }),
    }));
    renderSidebar();
    await waitFor(() => expect(screen.getAllByText('Agent Registry')).toHaveLength(1));
  });

  it('dispatches the open-command-palette event when the search trigger is clicked', async () => {
    const user = userEvent.setup();
    const handler = vi.fn();
    window.addEventListener('open-command-palette', handler);

    renderSidebar();
    await user.click(screen.getByText('Pesquisar...'));

    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('open-command-palette', handler);
  });

  it('renders the real NotificationCenter in the header instead of a hardcoded panel', () => {
    renderSidebar();

    // The notification bell + panel now live entirely inside NotificationCenter (Agente 12),
    // which owns its own /api/notifications fetch and state — Sidebar just mounts it.
    expect(screen.getByTestId('notification-center-stub')).toBeInTheDocument();
    expect(screen.queryByText('Painel de Alertas')).not.toBeInTheDocument();
    expect(screen.queryByText('Exemplo')).not.toBeInTheDocument();
  });

  it('removing a favorite shows a toast and updates the favorites section', async () => {
    const user = userEvent.setup();
    renderSidebar();

    // "Visão Geral" (/dashboard) is a default favorite, rendered once in the
    // Favoritos section and again in the Workspace section.
    const favoriteLabels = screen.getAllByText('Visão Geral');
    expect(favoriteLabels.length).toBeGreaterThanOrEqual(1);

    // Find the favorite-toggle (star) button next to the favorited link and click it.
    const favoriteLink = favoriteLabels[0].closest('a');
    expect(favoriteLink).not.toBeNull();
    const starButton = favoriteLink!.querySelector('button');
    expect(starButton).not.toBeNull();

    await user.click(starButton!);

    // Success is only declared after the PUT persistence resolves ok.
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith('Item removido dos favoritos', 'info'),
    );
  });

  it('favorite persistence failure reverts and declares error, never success', async () => {
    const user = userEvent.setup();
    // GET settings ok; PUT favorites fails with HTTP 500 (fetch still resolves).
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation((_url: string, init?: RequestInit) =>
          Promise.resolve(
            init?.method === 'PUT'
              ? { ok: false, status: 500, json: async () => ({}) }
              : { ok: true, json: async () => ({ settings: {} }) },
          ),
        ),
    );
    renderSidebar();

    const favoriteLink = screen.getAllByText('Visão Geral')[0].closest('a');
    const starButton = favoriteLink!.querySelector('button');
    await user.click(starButton!);

    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith(
        'Não foi possível salvar os favoritos. Tente novamente.',
        'error',
      ),
    );
    expect(mockShowToast).not.toHaveBeenCalledWith('Item removido dos favoritos', 'info');
    expect(mockShowToast).not.toHaveBeenCalledWith('Item adicionado aos favoritos!', 'success');
    // Reverted: the favorite is back in the Favoritos section.
    expect(screen.getAllByText('Visão Geral').length).toBeGreaterThanOrEqual(2);
  });
});
