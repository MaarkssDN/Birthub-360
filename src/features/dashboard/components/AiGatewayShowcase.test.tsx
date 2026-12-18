import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../lib/api.js', () => ({ api: { get } }));
vi.mock('../../../contexts/ThemeContext.js', () => ({ useTheme: () => ({ theme: 'dark' }) }));

import { AiGatewayShowcase } from './AiGatewayShowcase.js';

const base = {
  totalTokens: 1000,
  totalCost: 12.5,
  totalCalls: 40,
  avgLatencyMs: 300,
  costThisMonth: 9.75,
  byModel: [{ model: 'm1', tokens: 1000, cost: 12.5, calls: 40, avgLatencyMs: 300 }],
  daily: [{ day: '2026-12-13', tokens: 1000, cost: 12.5, calls: 40 }],
  unattributedCalls: 0,
  isEmpty: false,
};

describe('AiGatewayShowcase', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mostra custos reais do resumo', async () => {
    get.mockResolvedValue(base);
    render(<AiGatewayShowcase />);
    expect(await screen.findByText('US$ 9.75')).toBeTruthy();
    expect(screen.getByText('US$ 12.50')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/api/usage?days=30');
  });

  it('carregando não mostra custo', () => {
    get.mockReturnValue(new Promise(() => {}));
    render(<AiGatewayShowcase />);
    expect(screen.queryByText('US$ 9.75')).toBeNull();
  });

  it('vazio honesto sem inventar consumo', async () => {
    get.mockResolvedValue({ ...base, isEmpty: true, byModel: [], daily: [] });
    render(<AiGatewayShowcase />);
    expect(await screen.findByText('Nenhuma chamada de IA registrada ainda')).toBeTruthy();
    expect(screen.queryByText('US$ 9.75')).toBeNull();
  });

  it('erro mostra mensagem da API', async () => {
    get.mockRejectedValue(new Error('sem permissão'));
    render(<AiGatewayShowcase />);
    expect(await screen.findByText(/sem permissão/)).toBeTruthy();
  });
});
