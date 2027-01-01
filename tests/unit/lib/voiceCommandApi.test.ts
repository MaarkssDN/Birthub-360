import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  decideVoiceConfirmation,
  isCrmVoiceCommand,
  sendVoiceCommand,
} from '../../../src/lib/voiceCommandApi.js';

afterEach(() => vi.unstubAllGlobals());

describe('voiceCommandApi', () => {
  it('reconhece comandos CRM e ignora navegação local', () => {
    expect(isCrmVoiceCommand('criar lead chamado Ana')).toBe(true);
    expect(isCrmVoiceCommand('agendar reunião amanhã')).toBe(true);
    expect(isCrmVoiceCommand('mover deal para proposta enviada')).toBe(true);
    expect(isCrmVoiceCommand('abrir crm')).toBe(false);
    expect(isCrmVoiceCommand('contatos')).toBe(false);
  });

  it('envia transcript + commandId com credenciais e devolve o status do servidor', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      json: async () => ({ status: 'needs_confirmation', confirmationId: 'vconf-x' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendVoiceCommand('agendar reunião');
    expect(result.status).toBe('needs_confirmation');
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe('/api/voice-commands');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body).commandId).toBeTruthy();
  });

  it('resposta sem status vira failed honesto, nunca sucesso', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ status: 500, json: async () => ({}) }),
    );
    expect((await decideVoiceConfirmation('vconf-x', 'confirm')).status).toBe('failed');
  });
});
