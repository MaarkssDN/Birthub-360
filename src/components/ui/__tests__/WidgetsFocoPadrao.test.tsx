import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ playbook: null }),
}));
vi.mock('../../../lib/api.js', () => ({ api: { post: vi.fn() } }));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));
vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({
    currentUser: { role: 'ADMIN' },
    isAdmin: true,
    canAccessCommercialIntelligence: true,
    canAccessCopilotoIa: true,
  }),
}));

import { AIEmailGenerator } from '../AIEmailGenerator.js';
import { ModuleAgentWidget } from '../ModuleAgentWidget.js';

afterEach(() => {
  cleanup();
});

const PADRAO = ['focus-visible:ring-2', 'focus-visible:ring-focus-ring'];

describe('AIEmailGenerator — foco visível padrão', () => {
  it('botões de tom e canal têm anel focus-visible com token', () => {
    render(<AIEmailGenerator companyName="Empresa Sintética" />);
    for (const name of ['Consultivo', 'Direto', 'Foco ROI', 'Hiper-personalizado']) {
      const btn = screen.getByRole('button', { name });
      for (const cls of PADRAO) expect(btn.className).toContain(cls);
      expect(btn.className).not.toContain('focus:ring-1');
    }
  });
});

describe('ModuleAgentWidget — foco visível padrão', () => {
  it('botão flutuante do copiloto tem anel focus-visible com token', () => {
    render(<ModuleAgentWidget activeTab="dashboard" />);
    const btn = screen.getByRole('button', { name: /Abrir copiloto/ });
    for (const cls of PADRAO) expect(btn.className).toContain(cls);
    expect(btn.className).not.toContain('focus:ring-brand');
  });
});
