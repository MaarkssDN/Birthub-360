import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiPost = vi.fn();
vi.mock('../../../lib/api.js', () => ({
  api: { post: (...args: unknown[]) => apiPost(...args) },
}));
vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({
    info: { label: 'Playbook X', description: 'desc' },
    playbook: 'x',
    setPlaybook: vi.fn(),
  }),
}));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

import { AIEmailGenerator } from '../AIEmailGenerator.js';
import { CopyButton } from '../CopyButton.js';

afterEach(() => {
  cleanup();
  apiPost.mockReset();
});

describe('copiar consistente — mesmo rótulo e feedback (WCAG 3.2.4)', () => {
  it('CopyButton e AIEmailGenerator usam Copiar/Copiado! com anúncio; falha alerta', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<CopyButton value="sintetico" showText />);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copiado!'));
    cleanup();

    apiPost.mockResolvedValue({
      result: { subject: 'Assunto', body: 'Corpo', icpAnalysis: 'ok' },
    });
    writeText.mockRejectedValueOnce(new Error('negado'));
    render(<AIEmailGenerator />);
    fireEvent.click(screen.getByRole('button', { name: 'Sintetizar E-mail com IA' }));
    await waitFor(() => expect(screen.getByDisplayValue('Assunto')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Copiar texto' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível copiar'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copiar texto' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copiado!' })).toBeInTheDocument(),
    );
    expect(screen.getAllByRole('status').some((el) => el.textContent === 'Copiado!')).toBe(true);
  });
});
