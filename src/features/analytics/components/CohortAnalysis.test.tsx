import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
vi.mock('../../../lib/api.js', () => ({ api: { get: (...args: unknown[]) => get(...args) } }));

import { CohortAnalysis } from './CohortAnalysis.js';

describe('CohortAnalysis', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mostra linhas reais com percentuais calculados', async () => {
    get.mockResolvedValue({
      cohorts: [{ month: '2026-11', total: 20, won30d: 5, won60d: 8 }],
    });
    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-11')).toBeTruthy();
    expect(document.body.textContent).toContain('5 (25%)');
    expect(document.body.textContent).toContain('8 (40%)');
  });

  it('duas cohorts aparecem em linhas separadas', async () => {
    get.mockResolvedValue({
      cohorts: [
        { month: '2026-10', total: 10, won30d: 2, won60d: 3 },
        { month: '2026-11', total: 20, won30d: 5, won60d: 8 },
      ],
    });
    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-10')).toBeTruthy();
    expect(screen.getByText('2026-11')).toBeTruthy();
  });

  it('três cohorts aparecem em linhas separadas', async () => {
    get.mockResolvedValue({
      cohorts: [
        { month: '2026-09', total: 4, won30d: 1, won60d: 2 },
        { month: '2026-10', total: 10, won30d: 2, won60d: 3 },
        { month: '2026-11', total: 20, won30d: 5, won60d: 8 },
      ],
    });
    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-09')).toBeTruthy();
    expect(screen.getByText('2026-10')).toBeTruthy();
    expect(screen.getByText('2026-11')).toBeTruthy();
  });

  it('quatro cohorts aparecem em linhas separadas', async () => {
    get.mockResolvedValue({
      cohorts: [
        { month: '2026-08', total: 2, won30d: 1, won60d: 1 },
        { month: '2026-09', total: 4, won30d: 1, won60d: 2 },
        { month: '2026-10', total: 10, won30d: 2, won60d: 3 },
        { month: '2026-11', total: 20, won30d: 5, won60d: 8 },
      ],
    });
    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-08')).toBeTruthy();
    expect(screen.getByText('2026-11')).toBeTruthy();
  });

  it('total zero não divide por zero', async () => {
    get.mockResolvedValue({ cohorts: [{ month: '2026-12', total: 0, won30d: 0, won60d: 0 }] });
    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-12')).toBeTruthy();
    expect(document.body.textContent).toContain('0 (0%)');
    expect(document.body.textContent).not.toContain('NaN');
  });

  it('conversão total mostra 100%', async () => {
    get.mockResolvedValue({ cohorts: [{ month: '2026-09', total: 4, won30d: 4, won60d: 4 }] });
    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-09')).toBeTruthy();
    expect(document.body.textContent).toContain('4 (100%)');
  });

  it('carregando declara espera sem tabela', () => {
    get.mockReturnValue(new Promise(() => {}));
    render(<CohortAnalysis />);
    expect(screen.getByText('Carregando cohort...')).toBeTruthy();
  });

  it('vazio mostra estado honesto', async () => {
    get.mockResolvedValue({ cohorts: [] });
    render(<CohortAnalysis />);
    expect(await screen.findByText(/Nenhum dado de cohort/)).toBeTruthy();
  });

  it('falha da API mostra erro, não tabela inventada', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    get.mockImplementation(() => Promise.reject(new Error('boom')));
    render(<CohortAnalysis />);
    expect(await screen.findByText(/Erro ao carregar dados de cohort/)).toBeTruthy();
  });
});
