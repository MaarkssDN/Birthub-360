import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../lib/api.js', () => ({ api: { get } }));

import { voiceHubApi } from './voiceHub.api.js';

const serie = [
  { date: '2026-12-11', calls: 2 },
  { date: '2026-12-12', calls: 3 },
];

describe('voiceHubApi.getDailyCalls', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('sem argumento pede os últimos 30 dias na rota de volume diário', async () => {
    get.mockResolvedValue({ days: 30, timezone: 'America/Sao_Paulo', series: serie });
    const report = await voiceHubApi.getDailyCalls();
    expect(get).toHaveBeenCalledWith('/api/integrations/birth-voice/calls/daily?days=30');
    expect(report).toEqual({ days: 30, timezone: 'America/Sao_Paulo', series: serie });
  });

  it('clampa a janela pedida entre 1 e 90 dias, trunca fração e cai em 30 quando inválida', async () => {
    get.mockResolvedValue({ days: 1, timezone: 'America/Sao_Paulo', series: [] });
    await voiceHubApi.getDailyCalls(0);
    await voiceHubApi.getDailyCalls(-5);
    await voiceHubApi.getDailyCalls(7.9);
    await voiceHubApi.getDailyCalls(500);
    await voiceHubApi.getDailyCalls(Number.NaN);
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/api/integrations/birth-voice/calls/daily?days=30',
      '/api/integrations/birth-voice/calls/daily?days=1',
      '/api/integrations/birth-voice/calls/daily?days=7',
      '/api/integrations/birth-voice/calls/daily?days=90',
      '/api/integrations/birth-voice/calls/daily?days=30',
    ]);
  });

  it('aceita resposta ainda envelopada em { data } e devolve o relatório de dentro', async () => {
    get.mockResolvedValue({ data: { days: 7, timezone: 'America/Sao_Paulo', series: serie } });
    await expect(voiceHubApi.getDailyCalls(7)).resolves.toEqual({
      days: 7,
      timezone: 'America/Sao_Paulo',
      series: serie,
    });
  });

  it('relatório sem days/timezone/series usa a janela pedida, fuso de São Paulo e série vazia', async () => {
    get.mockResolvedValue({});
    await expect(voiceHubApi.getDailyCalls(14)).resolves.toEqual({
      days: 14,
      timezone: 'America/Sao_Paulo',
      series: [],
    });
  });

  it('series que não é lista vira lista vazia, sem inventar pontos', async () => {
    get.mockResolvedValue({ days: 30, timezone: 'America/Sao_Paulo', series: null });
    const report = await voiceHubApi.getDailyCalls(30);
    expect(report.series).toEqual([]);
  });

  it('erro da API propaga para quem chamou, em vez de virar zero', async () => {
    get.mockRejectedValue(new Error('Sem permissão (ADMIN/GESTOR).'));
    await expect(voiceHubApi.getDailyCalls()).rejects.toThrow('Sem permissão (ADMIN/GESTOR).');
  });
});
