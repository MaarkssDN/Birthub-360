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

import { AIEmailGenerator } from '../AIEmailGenerator.js';
import { Button } from '../Button.js';

afterEach(cleanup);

// WCAG 1.4.11: restante do lote contraste-nao-texto — campos crus editáveis
// do AIEmailGenerator e Button outline (fundo transparente, identificação
// depende da borda) usavam border-line decorativa (1,28:1 claro).
describe('bordas cruas — controle editável/outline usa border-input (WCAG 1.4.11)', () => {
  it('AIEmailGenerator: assunto e corpo editáveis com border-input', async () => {
    render(<AIEmailGenerator companyName="Empresa Sintética" />);
    fireEvent.click(screen.getByRole('button', { name: /Sintetizar E-mail com IA/ }));
    const assunto = await screen.findByLabelText(/Assunto Recomendado/);
    for (const campo of [assunto, screen.getByLabelText(/Corpo da Mensagem/)]) {
      expect(campo.className).toContain('border-input');
      expect(campo.className).not.toMatch(/(^|\s)border-line(\s|$)/);
    }
  });

  it('Button outline com border-input; ghost segue sem borda (texto identifica)', () => {
    render(
      <>
        <Button variant="outline">Cancelar</Button>
        <Button variant="ghost">Limpar</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Cancelar' }).className).toContain('border-input');
    expect(screen.getByRole('button', { name: 'Limpar' }).className).toContain(
      'border-transparent',
    );
  });
});
