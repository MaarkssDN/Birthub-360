import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getDailyCalls } = vi.hoisted(() => ({ getDailyCalls: vi.fn() }));
vi.mock('../../api/voiceHub.api.js', () => ({
  voiceHubApi: { getDailyCalls: (...args: unknown[]) => getDailyCalls(...args) },
}));

type AnalyticsPageComponent = typeof import('./Analytics.js').default;

async function carregarPagina(): Promise<AnalyticsPageComponent> {
  vi.resetModules();
  return (await import('./Analytics.js')).default;
}

const serie = [
  { date: '2026-12-10', calls: 4 },
  { date: '2026-12-11', calls: 0 },
  { date: '2026-12-12', calls: 1 },
];

const relatorio = (series: typeof serie) => ({ days: 30, timezone: 'America/Sao_Paulo', series });

describe('AnalyticsPage (Voice Hub) — volume diário real', () => {
  beforeEach(() => {
    getDailyCalls.mockReset();
    vi.stubEnv('VITE_SHOW_DEMO_ANALYTICS', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('mostra carregamento antes da resposta e depois o total real recebido da API', async () => {
    let resolver: (v: unknown) => void = () => {};
    getDailyCalls.mockReturnValue(
      new Promise((resolve) => {
        resolver = resolve;
      }),
    );
    const AnalyticsPage = await carregarPagina();
    render(<AnalyticsPage />);
    expect(getDailyCalls).toHaveBeenCalledWith(30);
    expect(screen.getByText(/Carregando volume de chamadas/)).toBeTruthy();

    await act(async () => {
      resolver(relatorio(serie));
    });
    expect(await screen.findByText(/5 chamadas registradas no período/)).toBeTruthy();
    expect(screen.queryByText(/Carregando volume de chamadas/)).toBeNull();
  });

  it('série toda zerada mostra estado vazio honesto', async () => {
    getDailyCalls.mockResolvedValue(relatorio([{ date: '2026-12-12', calls: 0 }]));
    const AnalyticsPage = await carregarPagina();
    render(<AnalyticsPage />);
    expect(await screen.findByText(/Nenhuma chamada registrada no período/)).toBeTruthy();
  });

  it('erro Error mostra a mensagem real e não mostra total', async () => {
    getDailyCalls.mockRejectedValue(new Error('Sem permissão (ADMIN/GESTOR).'));
    const AnalyticsPage = await carregarPagina();
    render(<AnalyticsPage />);
    expect(await screen.findByText(/Não foi possível carregar o volume de chamadas/)).toBeTruthy();
    expect(screen.getByText(/Sem permissão \(ADMIN\/GESTOR\)\./)).toBeTruthy();
    expect(screen.queryByText(/chamadas? registradas? no período/)).toBeNull();
  });

  it('rejeição que não é Error mostra a mensagem padrão de erro inesperado', async () => {
    getDailyCalls.mockRejectedValue('falha sintética sem Error');
    const AnalyticsPage = await carregarPagina();
    render(<AnalyticsPage />);
    expect(await screen.findByText(/Erro inesperado ao buscar os dados\./)).toBeTruthy();
  });

  it('sem ativação explícita não mostra dados de demonstração', async () => {
    vi.stubEnv('VITE_SHOW_DEMO_ANALYTICS', 'false');
    getDailyCalls.mockResolvedValue(relatorio(serie));
    const AnalyticsPage = await carregarPagina();
    render(<AnalyticsPage />);
    await screen.findByText(/5 chamadas registradas no período/);
    expect(screen.queryByText(/Dados de exemplo/)).toBeNull();
    expect(screen.queryByText('1,240')).toBeNull();
    expect(screen.queryByText('Funil de Conversão')).toBeNull();
  });

  it('em DEV com VITE_SHOW_DEMO_ANALYTICS=true mostra o selo e os blocos de demonstração rotulados', async () => {
    vi.stubEnv('VITE_SHOW_DEMO_ANALYTICS', 'true');
    getDailyCalls.mockResolvedValue(relatorio(serie));
    const AnalyticsPage = await carregarPagina();
    render(<AnalyticsPage />);
    await screen.findByText(/5 chamadas registradas no período/);
    expect(screen.getByText(/Dados de exemplo/)).toBeTruthy();
    expect(screen.getByText('1,240')).toBeTruthy();
    expect(screen.getByText('Funil de Conversão')).toBeTruthy();
  });

  it('desmontar antes da resposta não aplica o resultado tardio nem gera erro', async () => {
    const erros = vi.spyOn(console, 'error').mockImplementation(() => {});
    let resolver: (v: unknown) => void = () => {};
    getDailyCalls.mockReturnValue(
      new Promise((resolve) => {
        resolver = resolve;
      }),
    );
    const AnalyticsPage = await carregarPagina();
    const { unmount } = render(<AnalyticsPage />);
    unmount();
    await act(async () => {
      resolver(relatorio(serie));
    });
    await waitFor(() => expect(screen.queryByText(/chamadas registradas no período/)).toBeNull());
    expect(erros).not.toHaveBeenCalled();
    erros.mockRestore();
  });

  it('desmontar antes de uma rejeição tardia não gera rejeição não tratada', async () => {
    let rejeitar: (e: unknown) => void = () => {};
    getDailyCalls.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejeitar = reject;
      }),
    );
    const AnalyticsPage = await carregarPagina();
    const { unmount } = render(<AnalyticsPage />);
    unmount();
    await act(async () => {
      rejeitar(new Error('erro tardio sintético'));
    });
    expect(screen.queryByText(/Não foi possível carregar/)).toBeNull();
  });
});
