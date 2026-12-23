// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotificationCenter } from './NotificationCenter.js';

function jsonResponse(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

const emptyFeed = { items: [], unreadCount: 0, page: 1, pageSize: 20, total: 0, totalPages: 1 };

describe('NotificationCenter — aria-live e badge (gap id3734)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('inclui a contagem de não lidas no aria-label e esconde o badge visual do leitor de tela', async () => {
    vi.mocked(fetch).mockImplementation(() =>
      jsonResponse({
        items: [
          { id: 'n1', title: 'A', message: 'msg', isRead: false, createdAt: new Date().toISOString() },
        ],
        unreadCount: 3,
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
      }),
    );

    render(<NotificationCenter />);

    const button = await screen.findByRole('button', { name: 'Notificações, 3 não lidas' });
    expect(button.querySelector('span[aria-hidden="true"]')?.textContent).toBe('3');
  });

  it('anuncia o loading com role=status e aria-busy no painel', async () => {
    vi.mocked(fetch).mockImplementation(() => new Promise<Response>(() => {}));

    const user = userEvent.setup();
    render(<NotificationCenter />);

    await user.click(screen.getByRole('button', { name: 'Notificações' }));

    const status = screen.getByRole('status', { name: 'Carregando notificações' });
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status.parentElement).toHaveAttribute('aria-busy', 'true');
  });

  it('anuncia o erro com role=alert', async () => {
    vi.mocked(fetch).mockImplementation(() => jsonResponse({}, false, 500));

    const user = userEvent.setup();
    render(<NotificationCenter />);

    await user.click(screen.getByRole('button', { name: 'Notificações' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar as notificações.');
  });

  it('anuncia o estado vazio com role=status', async () => {
    vi.mocked(fetch).mockImplementation(() => jsonResponse(emptyFeed));

    const user = userEvent.setup();
    render(<NotificationCenter />);

    await user.click(screen.getByRole('button', { name: 'Notificações' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Nenhuma notificação');
  });
});
