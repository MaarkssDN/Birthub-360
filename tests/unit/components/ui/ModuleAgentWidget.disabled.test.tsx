import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('../../../../src/contexts/AuthContext.js', () => ({
  useAuth: () => ({
    currentUser: { id: 'usr-1', role: 'ADMIN', organizationId: 'org-test' },
    isAdmin: true,
    canAccessCommercialIntelligence: true,
    canAccessCopilotoIa: true,
  }),
}));

vi.mock('../../../../src/lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));

const readSseStream = vi.fn();
const sseRequestInit = vi.fn((body: unknown, signal?: AbortSignal) => ({
  method: 'POST',
  body: JSON.stringify(body),
  signal,
}));

vi.mock('../../../../src/lib/sse.js', () => ({
  readSseStream: (...args: unknown[]) => readSseStream(...args),
  sseRequestInit: (...args: unknown[]) => sseRequestInit(...(args as [unknown, AbortSignal?])),
}));

import { ModuleAgentWidget } from '../../../../src/components/ui/ModuleAgentWidget.js';

function openWidget() {
  render(<ModuleAgentWidget activeTab="crm" />);
  fireEvent.click(screen.getByRole('button', { name: /Abrir copiloto Orbit/i }));
  return screen.getByRole('textbox', { name: /Mensagem ou instrução para o copiloto Orbit/i });
}

describe('ModuleAgentWidget — motivo do disabled', () => {
  beforeEach(() => {
    readSseStream.mockReset();
    sseRequestInit.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, body: {} }),
    );
  });

  it('enviar sem texto expõe o motivo e habilita sem motivo ao digitar', () => {
    const input = openWidget();
    const send = screen.getByRole('button', {
      name: 'Enviar comando para o copiloto (indisponível: digite uma mensagem para enviar)',
    });

    expect(send).toBeDisabled();
    expect(send).toHaveAttribute('title', 'Digite uma mensagem para enviar');
    const reasonId = send.getAttribute('aria-describedby');
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId as string)).toHaveTextContent(
      'Digite uma mensagem para enviar',
    );
    expect(input).not.toHaveAttribute('title');
    expect(input).not.toHaveAttribute('aria-describedby');

    fireEvent.change(input, { target: { value: 'Auditar o funil' } });

    const enabledSend = screen.getByRole('button', { name: 'Enviar comando para o copiloto' });
    expect(enabledSend).toBeEnabled();
    expect(enabledSend).not.toHaveAttribute('title');
    expect(enabledSend).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Digite uma mensagem para enviar')).toBeNull();
  });

  it('textarea em streaming expõe o motivo do disabled', async () => {
    readSseStream.mockImplementation(() => new Promise<void>(() => {}));
    const input = openWidget();

    fireEvent.change(input, { target: { value: 'Missão longa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comando para o copiloto' }));

    expect(await screen.findByRole('button', { name: 'Cancelar comando do copiloto' })).toBeDefined();
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute(
      'title',
      'Aguarde a resposta do copiloto para enviar outra mensagem',
    );
    const reasonId = input.getAttribute('aria-describedby');
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId as string)).toHaveTextContent(
      'Aguarde a resposta do copiloto para enviar outra mensagem',
    );
  });
});
