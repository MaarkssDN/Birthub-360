import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { toast } from '../../../lib/toast.js';
import { CopilotTrigger } from '../CopilotTrigger.js';
import { Toaster } from '../Toaster.js';
import { VoiceCommandWidget } from '../VoiceCommandWidget.js';

afterEach(cleanup);

// WCAG 2.5.7: toda ação por arrastar/gesto tem alternativa de clique simples.
// Varredura ui/: o único drag em uso real é o swipe do Toaster, que já tem
// botão "Fechar notificação"; dicas hover-only já abrem também em foco.
describe('gesto/arrastar — alternativa de clique e dica em foco (WCAG 2.5.7)', () => {
  it('Toaster dispensa pelo botão, sem precisar arrastar', async () => {
    render(<Toaster />);
    act(() => {
      toast.success('Salvo sintético');
    });
    expect(await screen.findByText('Salvo sintético')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar notificação' }));
    await waitFor(() => expect(screen.queryByText('Salvo sintético')).toBeNull());
  });

  it('dicas hover dos botões flutuantes também aparecem em foco e são aria-hidden', () => {
    const { container } = render(
      <>
        <CopilotTrigger />
        <VoiceCommandWidget />
      </>,
    );
    const dicas = [...container.querySelectorAll('[class*="group-hover:opacity-100"]')];
    expect(dicas.length).toBeGreaterThanOrEqual(2);
    for (const dica of dicas) {
      expect(dica).toHaveAttribute('aria-hidden', 'true');
      expect(dica.className).toMatch(/group-focus-(visible|within):opacity-100/);
    }
    // Nome acessível não depende da dica visual.
    expect(screen.getByRole('button', { name: /Abrir copiloto comercial/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Comando de Voz por Microfone' })).toBeTruthy();
  });
});
