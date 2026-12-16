import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ info: { label: 'Sintético', description: '' } }),
}));
vi.mock('../../../lib/api.js', () => ({
  api: {
    post: vi.fn(async () => ({
      result: { subject: 'Assunto', body: 'Corpo', icpAnalysis: '' },
    })),
  },
}));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { AIEmailGenerator } from '../AIEmailGenerator.js';
import { FloatingNavbar } from '../FloatingNavbar.js';

afterEach(() => cleanup());

describe('LinksA11y', () => {
  it('AIEmailGenerator: link mailto nomeia destino e tem foco padrão', async () => {
    render(<AIEmailGenerator companyName="Empresa Sintética" phone="11999990000" />);
    fireEvent.click(screen.getByRole('button', { name: /Sintetizar E-mail/ }));
    const link = await screen.findByRole('link', {
      name: 'Enviar e-mail (abre seu cliente de e-mail)',
    });
    expect(link.getAttribute('href')).toContain('mailto:');
    expect(link.className).toContain('focus-visible:ring-2');
    expect(link.className).toContain('focus-visible:ring-focus-ring');
  });

  it('FloatingNavbar: logo é link nomeado com foco padrão', () => {
    render(<FloatingNavbar />);
    const logo = screen.getByRole('link', { name: 'Birth Hub 360° — voltar ao início' });
    expect(logo.getAttribute('href')).toBe('#hero');
    expect(logo.className).toContain('focus-visible:ring-focus-ring');
  });
});
