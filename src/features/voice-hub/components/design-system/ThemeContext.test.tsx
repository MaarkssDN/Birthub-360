// @vitest-environment jsdom

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from './ThemeContext.js';

function ThemeProbe() {
  const { theme, setTheme } = useTheme();
  return (
    <button type="button" onClick={() => setTheme('dark')}>
      tema: {theme}
    </button>
  );
}

describe('ThemeProvider', () => {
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

  it('persists theme with PUT (merge), never POST (wholesale replace)', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: /tema:/ }));

    const fetchMock = vi.mocked(fetch);
    const writeCall = fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method !== undefined,
    );
    expect(writeCall).toBeDefined();
    // POST /api/settings replaces the whole settings blob server-side
    // (saveUserSettings merge=false) and would wipe favorites/recents/
    // preferences; PUT merges only the theme key.
    expect((writeCall![1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse((writeCall![1] as RequestInit).body as string)).toEqual({
      settings: { theme: 'dark' },
    });
  });

  it('reverts theme when persistence fails (HTTP error still resolves fetch)', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === 'PUT'
          ? { ok: false, status: 500, json: async () => ({}) }
          : { ok: true, json: async () => ({ settings: {} }) },
      ),
    );
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole('button', { name: /tema:/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /tema:/ })).toHaveTextContent('tema: light'),
    );
  });
});
