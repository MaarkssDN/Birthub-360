import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ info: { label: 'Sintético', description: '' } }),
}));
vi.mock('../../../lib/api.js', () => ({
  api: {
    post: vi.fn(async () => ({
      result: { subject: 'Assunto sintético', body: 'Corpo sintético', icpAnalysis: 'ICP' },
    })),
  },
}));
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

afterEach(cleanup);

describe('autofill — campos gerados e de conversa sem preenchimento automático', () => {
  it('AIEmailGenerator: assunto e corpo gerados têm autoComplete=off', async () => {
    render(<AIEmailGenerator companyName="Empresa Sintética" />);
    fireEvent.click(screen.getByRole('button', { name: /Sintetizar E-mail com IA/ }));
    const assunto = await screen.findByLabelText(/Assunto Recomendado/);
    expect(assunto).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByLabelText(/Corpo da Mensagem/)).toHaveAttribute('autocomplete', 'off');
  });

  it('ModuleAgentWidget: campo de conversa tem autoComplete=off', () => {
    render(<ModuleAgentWidget activeTab="dashboard" />);
    fireEvent.click(screen.getByRole('button', { name: /Abrir copiloto/ }));
    expect(screen.getByLabelText(/Mensagem ou instrução para o copiloto/)).toHaveAttribute(
      'autocomplete',
      'off',
    );
  });
});
