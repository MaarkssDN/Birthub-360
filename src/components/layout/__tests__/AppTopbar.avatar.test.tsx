// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppTopbar } from '../AppTopbar.js';

/**
 * Gap id4146: a foto configurada em Settings (User.image) nunca aparecia no
 * shell — o topbar renderizava sempre só a inicial. Estes testes fixam:
 * com image → <img> decorativa dentro do avatar nomeado; sem image ou com
 * erro de carregamento → inicial.
 */

const mockUser = vi.hoisted(() => ({
  current: { id: 'u1', role: 'ADMIN', name: 'Marina', image: null as string | null },
}));

vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: mockUser.current, logout: vi.fn() }),
}));

vi.mock('@/contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('@/features/notifications/notifications.api.js', () => ({
  notificationsApi: { list: vi.fn().mockResolvedValue({ unread: 0 }) },
}));

afterEach(() => {
  cleanup();
  mockUser.current.image = null;
});

function renderTopbar() {
  return render(
    <MemoryRouter>
      <AppTopbar activeTab="dashboard" />
    </MemoryRouter>,
  );
}

describe('AppTopbar — foto do usuário (id4146)', () => {
  it('com image, mostra a foto decorativa dentro do avatar nomeado', () => {
    mockUser.current.image = 'https://example.com/foto.png';
    renderTopbar();
    const avatar = screen.getByTestId('topbar-avatar');
    expect(avatar).toHaveAttribute('aria-label', 'Avatar de Marina');
    const img = avatar.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('src', 'https://example.com/foto.png');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('aria-hidden', 'true');
    expect(avatar.textContent).not.toContain('M');
  });

  it('sem image, mantém a inicial', () => {
    renderTopbar();
    const avatar = screen.getByTestId('topbar-avatar');
    expect(avatar.querySelector('img')).toBeNull();
    expect(avatar.textContent).toContain('M');
  });

  it('se a foto falhar ao carregar, volta para a inicial', () => {
    mockUser.current.image = 'https://example.com/quebrada.png';
    renderTopbar();
    const avatar = screen.getByTestId('topbar-avatar');
    const img = avatar.querySelector('img');
    expect(img).not.toBeNull();
    fireEvent.error(img as HTMLImageElement);
    expect(avatar.querySelector('img')).toBeNull();
    expect(avatar.textContent).toContain('M');
  });
});
