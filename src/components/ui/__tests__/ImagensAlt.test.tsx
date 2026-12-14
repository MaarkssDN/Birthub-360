import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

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

import { CopilotTrigger } from '../CopilotTrigger.js';
import { ModuleAgentWidget } from '../ModuleAgentWidget.js';
import { TechToolLogo } from '../TechToolLogo.js';

describe('ImagensAlt', () => {
  it('ModuleAgentWidget: avatar decorativo não duplica o nome; presença anunciada', () => {
    const { container } = render(<ModuleAgentWidget activeTab="dashboard" />);
    expect(screen.getByRole('button', { name: /Abrir copiloto .+ \(online\)/ })).toBeTruthy();
    const imgs = container.querySelectorAll('img');
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toBe('');
      expect(img.getAttribute('aria-hidden')).toBe('true');
    }
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('TechToolLogo: logo decorativo oculto, nome vem do texto', () => {
    const { container } = render(<TechToolLogo techName="React" />);
    const btn = screen.getByRole('button', { name: /React/ });
    expect(btn.querySelector('svg')?.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(container.querySelector('[role="img"]')).toBeNull();
  });

  it('CopilotTrigger: disponibilidade anunciada, ponto decorativo oculto', () => {
    render(<CopilotTrigger />);
    const btn = screen.getByRole('button', { name: /Abrir copiloto comercial .+ \(disponível\)/ });
    expect(btn.querySelector('.bg-success')?.closest('[aria-hidden="true"]')).toBeTruthy();
  });
});
