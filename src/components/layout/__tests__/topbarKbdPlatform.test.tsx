// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppTopbar, commandPaletteShortcutLabel } from '../AppTopbar.js';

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

describe('AppTopbar — kbd por plataforma (id4327)', () => {
  it('Apple mostra ⌘K; Windows/Linux mostram Ctrl+K', () => {
    expect(commandPaletteShortcutLabel('macOS')).toBe('⌘K');
    expect(commandPaletteShortcutLabel('MacIntel')).toBe('⌘K');
    expect(commandPaletteShortcutLabel('iPhone')).toBe('⌘K');
    expect(commandPaletteShortcutLabel('Windows')).toBe('Ctrl+K');
    expect(commandPaletteShortcutLabel('Win32')).toBe('Ctrl+K');
    expect(commandPaletteShortcutLabel('Linux x86_64')).toBe('Ctrl+K');
  });

  it('kbd renderizado acompanha a plataforma do navegador', () => {
    const original = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
    Object.defineProperty(window.navigator, 'platform', {
      value: 'Win32',
      configurable: true,
    });
    try {
      render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/app'] },
          React.createElement(AppTopbar, { activeTab: 'dashboard' }),
        ),
      );
      expect(screen.getByTestId('topbar-command-palette-kbd')).toHaveTextContent('Ctrl+K');
      // aria-keyshortcuts segue anunciando os dois modificadores reais.
      expect(screen.getByTestId('topbar-command-palette')).toHaveAttribute(
        'aria-keyshortcuts',
        'Control+K Meta+K',
      );
    } finally {
      if (original) Object.defineProperty(window.navigator, 'platform', original);
    }
  });
});
