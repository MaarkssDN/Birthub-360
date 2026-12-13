import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get, put } = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('../../../lib/api.js', () => ({ api: { get, put } }));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { AIConfigCenter } from './AIConfigCenter.js';

describe('AIConfigCenter', () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
  });

  it('carrega configuração salva e mostra as ferramentas', async () => {
    get.mockResolvedValue([
      { toolKey: 'script_call', provider: 'Groq', model: 'local-llama3', temperature: 0.8 },
    ]);
    render(<AIConfigCenter />);
    expect(await screen.findByText('Script de Cold Call')).toBeTruthy();
    expect(screen.getByText(/Temperatura \(0\.80\)/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/api/intelligence/ai-settings');
  });

  it('carregando declara espera sem ferramentas', () => {
    get.mockReturnValue(new Promise(() => {}));
    render(<AIConfigCenter />);
    expect(screen.getByText(/Carregando configurações/)).toBeTruthy();
    expect(screen.queryByText('Script de Cold Call')).toBeNull();
  });

  it('modelo desconhecido cai no padrão sem inventar provedor', async () => {
    get.mockResolvedValue([
      { toolKey: 'script_call', provider: 'X', model: 'modelo-fantasma', temperature: 0.5 },
    ]);
    render(<AIConfigCenter />);
    expect(await screen.findByText('Script de Cold Call')).toBeTruthy();
    expect(screen.queryByText('X')).toBeNull();
    expect(screen.getAllByText('Groq').length).toBeGreaterThan(0);
  });

  it('falha ao carregar mostra erro da API', async () => {
    get.mockRejectedValue(new Error('sem acesso'));
    render(<AIConfigCenter />);
    expect(await screen.findByText(/sem acesso/)).toBeTruthy();
  });

  it('sem configuração salva mostra ferramentas padrão', async () => {
    get.mockResolvedValue([]);
    render(<AIConfigCenter />);
    expect(await screen.findByText('Script de Cold Call')).toBeTruthy();
  });

  it('falha ao salvar mostra erro', async () => {
    get.mockResolvedValue([]);
    put.mockRejectedValue(new Error('falha ao salvar'));
    render(<AIConfigCenter />);
    await screen.findByText('Script de Cold Call');
    fireEvent.click(screen.getByText('Salvar Configurações'));
    expect(await screen.findByText(/falha ao salvar/)).toBeTruthy();
  });

  it('salvar envia as configurações', async () => {
    get.mockResolvedValue([]);
    put.mockResolvedValue({});
    render(<AIConfigCenter />);
    await screen.findByText('Script de Cold Call');
    fireEvent.click(screen.getByText('Salvar Configurações'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][0]).toBe('/api/intelligence/ai-settings');
    expect(await screen.findByText('Salvo!')).toBeTruthy();
  });
});
