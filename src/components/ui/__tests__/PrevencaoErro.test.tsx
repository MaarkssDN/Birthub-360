import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const post = vi.fn(async () => ({
  result: { subject: 'Assunto sintético', body: 'Corpo sintético', icpAnalysis: 'ICP' },
}));
vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ info: { label: 'Sintético', description: '' } }),
}));
vi.mock('../../../lib/api.js', () => ({ api: { post: (...a: unknown[]) => post(...(a as [])) } }));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { AIEmailGenerator } from '../AIEmailGenerator.js';

describe('PrevencaoErro (WCAG 3.3.6)', () => {
  it('regerar sem edição não pede confirmação; com edição, confirma e cancelar preserva', async () => {
    render(<AIEmailGenerator />);
    fireEvent.click(screen.getByRole('button', { name: /Sintetizar E-mail com IA/ }));
    const subject = await screen.findByLabelText(/Assunto Recomendado/);
    expect(post).toHaveBeenCalledTimes(1);

    // Sem edição: regera direto, sem diálogo.
    fireEvent.click(screen.getByRole('button', { name: /Regerar com Novo Tom/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Com edição: pede confirmação; cancelar mantém o texto e não chama a API.
    fireEvent.change(subject, { target: { value: 'Assunto editado pela pessoa' } });
    fireEvent.click(screen.getByRole('button', { name: /Regerar com Novo Tom/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Descartar suas edições?' });
    expect(dialog).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(post).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText(/Assunto Recomendado/) as HTMLInputElement).value).toBe(
      'Assunto editado pela pessoa',
    );
  });
});
