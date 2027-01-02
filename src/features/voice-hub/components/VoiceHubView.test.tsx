import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getConnections: vi.fn(async () => []),
  get3CXConnections: vi.fn(async () => []),
  getColdCallStatus: vi.fn(async () => ({ enabled: false })),
  getSuppressions: vi.fn(async () => []),
  getActiveVoiceCadences: vi.fn(async () => []),
  getVoiceModuleAvailability: vi.fn(),
}));
vi.mock('../api/voiceHub.api.js', () => ({ voiceHubApi: api }));
vi.mock('../../../lib/toast.js', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { VoiceHubView } from './VoiceHubView.js';

afterEach(() => vi.clearAllMocks());

describe('VoiceHubView — disponibilidade medida, nunca presumida (Lena 65)', () => {
  it('not-ready (503): banner com motivo e discador desabilitado', async () => {
    api.getVoiceModuleAvailability.mockResolvedValue({
      state: 'not-ready',
      reason: 'Módulo indisponível: integração segura por organização ainda não concluída.',
    });
    render(<VoiceHubView />);
    expect(await screen.findByText(/503 MODULE_NOT_READY/)).toBeTruthy();
    expect(screen.getByLabelText(/ID do Lead/i)).toHaveProperty('disabled', true);
  });

  it('ready confirmado: sem banner de indisponibilidade e discador habilitado', async () => {
    api.getVoiceModuleAvailability.mockResolvedValue({ state: 'ready' });
    render(<VoiceHubView />);
    const input = await screen.findByLabelText(/ID do Lead/i);
    await vi.waitFor(() => expect(input).toHaveProperty('disabled', false));
    expect(screen.queryByText(/503 MODULE_NOT_READY/)).toBeNull();
  });

  it('cold call sem dados: métricas mostram —, nunca zero presumido', async () => {
    api.getVoiceModuleAvailability.mockResolvedValue({ state: 'ready' });
    api.getColdCallStatus.mockRejectedValueOnce(new Error('offline'));
    render(<VoiceHubView />);
    expect(await screen.findByText('Sem dados de cold call')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
  });

  it('fontes que falham: vazio vira "não foi possível carregar", não vazio real', async () => {
    api.getVoiceModuleAvailability.mockResolvedValue({ state: 'ready' });
    api.getActiveVoiceCadences.mockRejectedValueOnce(new Error('offline'));
    api.getSuppressions.mockRejectedValueOnce(new Error('offline'));
    render(<VoiceHubView />);
    expect(await screen.findByText(/Não foi possível carregar as cadências/)).toBeTruthy();
    expect(screen.getByText(/Não foi possível carregar a lista de supressão/)).toBeTruthy();
    expect(screen.queryByText(/Nenhuma cadência ativa/)).toBeNull();
  });

  it('a11y: atualizar tem rótulo acessível e região anuncia carregamento', async () => {
    api.getVoiceModuleAvailability.mockResolvedValue({ state: 'ready' });
    render(<VoiceHubView />);
    expect(screen.getByRole('button', { name: /Atualizar dados do Voice Hub/ })).toBeTruthy();
    expect(await screen.findByLabelText(/ID do Lead/i)).toBeTruthy();
  });

  it('unknown: discador desabilitado com motivo honesto, sem presumir pronto', async () => {
    api.getVoiceModuleAvailability.mockResolvedValue({
      state: 'unknown',
      reason: 'Não foi possível confirmar a disponibilidade do Voice Hub.',
    });
    render(<VoiceHubView />);
    expect(
      (await screen.findAllByText(/Não foi possível confirmar a disponibilidade/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText(/ID do Lead/i)).toHaveProperty('disabled', true);
  });
});
