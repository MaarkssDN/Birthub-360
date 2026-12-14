import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../../../lib/api.js';
import { SwarmObservability } from '../SwarmObservability';

vi.mock('../../../../lib/api.js', () => ({
  api: {
    get: vi.fn(async (url: string) =>
      url.endsWith('/agents')
        ? {
            data: {
              data: [
                {
                  id: 'SDR',
                  name: 'SDR',
                  role: 'Celula SDR',
                  status: 'WORKING',
                  tokensUsed: 120,
                  lastActive: '2026-12-13T00:00:00.000Z',
                },
              ],
            },
          }
        : {
            data: {
              data: [
                {
                  id: 'log-1',
                  timestamp: '06:00:00',
                  agent: 'SDR',
                  action: 'Inferência com local-llama3 (120 tokens, 900ms)',
                  level: 'info',
                },
              ],
            },
          },
    ),
  },
}));

describe('SwarmObservability', () => {
  it('exibe action da rota (não message inexistente) e agente com tokens', async () => {
    render(<SwarmObservability />);
    expect(await screen.findByText(/Inferência com local-llama3/)).toBeTruthy();
    expect(await screen.findByText(/ativo nos últimos 5 min/)).toBeTruthy();
    expect(screen.getAllByText(/120 tokens/).length).toBeGreaterThan(0);
  });
});

describe('SwarmObservability — erro da API', () => {
  it('mostra alerta em vez de lista vazia fingida', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('boom'));
    render(<SwarmObservability />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Não foi possível carregar/)).toBeTruthy();
  });
});
