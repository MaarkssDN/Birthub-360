import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readSseStream = vi.fn();
vi.mock('../../../lib/sse.js', () => ({
  readSseStream: (...args: unknown[]) => readSseStream(...args),
}));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

import { RealtimeFeed } from './RealtimeFeed.js';

describe('RealtimeFeed', () => {
  beforeEach(() => {
    readSseStream.mockReset();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('sem eventos mostra vazio honesto e selo ao vivo', async () => {
    readSseStream.mockResolvedValue(undefined);
    render(<RealtimeFeed />);
    expect(await screen.findByText('Nenhuma atividade recente.')).toBeTruthy();
    expect(screen.getByText('Ao vivo')).toBeTruthy();
  });

  it('evento DEAL_LOST aparece com mensagem real', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_LOST' }) });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('Negócio perdido/desqualificado.')).toBeTruthy();
  });

  it('evento DEAL_WON aparece como sucesso', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({
        event: 'crm_event',
        data: JSON.stringify({ type: 'DEAL_WON', dealTitle: 'Contrato Ana', value: 5000 }),
      });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('Negócio ganho!')).toBeTruthy();
    expect(screen.getByText('Sucesso')).toBeTruthy();
  });

  it('tipo desconhecido aparece como evento com o tipo recebido', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'LEAD_CREATED' }) });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('LEAD_CREATED')).toBeTruthy();
    expect(screen.getByText('Evento')).toBeTruthy();
  });

  it('dois eventos aparecem juntos no feed', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_WON' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_LOST' }) });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('Negócio ganho!')).toBeTruthy();
    expect(screen.getByText('Negócio perdido/desqualificado.')).toBeTruthy();
  });

  it('três eventos aparecem juntos', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_WON' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_LOST' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'LEAD_CREATED' }) });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('Negócio ganho!')).toBeTruthy();
    expect(screen.getByText('Negócio perdido/desqualificado.')).toBeTruthy();
    expect(screen.getByText('LEAD_CREATED')).toBeTruthy();
  });

  it('quatro eventos aparecem juntos', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_WON' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_LOST' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'LEAD_CREATED' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'TASK_CREATED' }) });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('Negócio ganho!')).toBeTruthy();
    expect(screen.getByText('LEAD_CREATED')).toBeTruthy();
    expect(screen.getByText('TASK_CREATED')).toBeTruthy();
  });

  it('cinco eventos aparecem juntos', async () => {
    readSseStream.mockImplementation(async (_res: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_WON' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'DEAL_LOST' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'LEAD_CREATED' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'TASK_CREATED' }) });
      onEvent({ event: 'crm_event', data: JSON.stringify({ type: 'CALL_LOGGED' }) });
    });
    render(<RealtimeFeed />);
    expect(await screen.findByText('CALL_LOGGED')).toBeTruthy();
    expect(screen.getByText('LEAD_CREATED')).toBeTruthy();
  });

  it('falha de conexão mostra offline com retry', async () => {
    readSseStream.mockImplementation(() => Promise.reject(new Error('down')));
    render(<RealtimeFeed />);
    expect(await screen.findByText(/Feed em tempo real desconectado/)).toBeTruthy();
    expect(screen.getByText('Offline')).toBeTruthy();
    readSseStream.mockResolvedValue(undefined);
    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(await screen.findByText('Nenhuma atividade recente.')).toBeTruthy();
  });
});
