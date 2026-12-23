// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPEN_COMMAND_PALETTE_EVENT } from '../../../lib/paletteIntent.js';
import { AppTopbar } from '../AppTopbar.js';

vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', role: 'ADMIN', name: 'Admin' }, logout: vi.fn() }),
}));
vi.mock('@/contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));
vi.mock('@/features/notifications/notifications.api.js', () => ({
  notificationsApi: { list: vi.fn().mockResolvedValue({ unread: 0 }) },
}));

afterEach(cleanup);

describe('AppTopbar — busca mobile (id4327)', () => {
  it('gatilho só-ícone <lg de 44px dispara o mesmo evento da palette', () => {
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/app'] },
        React.createElement(AppTopbar, { activeTab: 'dashboard' }),
      ),
    );
    const btn = screen.getByTestId('topbar-command-palette-mobile');
    expect(btn).toHaveClass('lg:hidden', 'h-11', 'w-11');
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(btn).toHaveAccessibleName('Buscar empresa, decisor ou comando');
    const spy = vi.fn();
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, spy);
    fireEvent.click(btn);
    expect(spy).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, spy);
  });

  it('gatilho desktop anuncia aria-haspopup dialog', () => {
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/app'] },
        React.createElement(AppTopbar, { activeTab: 'dashboard' }),
      ),
    );
    expect(screen.getByTestId('topbar-command-palette')).toHaveAttribute(
      'aria-haspopup',
      'dialog',
    );
  });
});
