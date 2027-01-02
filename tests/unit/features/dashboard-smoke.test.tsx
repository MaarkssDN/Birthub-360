import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';

// Arquivamento Voice Hub (Lena 65, aprovação Marcelo 2026-12-13): só o
// Overview preservado para reaproveitamento seletivo segue com smoke test;
// as demais páginas Dashboard foram arquivadas (tag de preservação).
import Overview from '@/features/voice-hub/pages/Dashboard/Overview.js';

describe('Smoke tests for Dashboard pages', () => {
  beforeAll(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [],
      text: async () => '',
    }));
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('renders Overview without crashing', () => {
    const { container } = render(
      <MemoryRouter>
        <Overview />
      </MemoryRouter>
    );
    expect(container).toBeTruthy();
  });
});
