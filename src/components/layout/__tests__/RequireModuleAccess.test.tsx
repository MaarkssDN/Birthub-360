import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireModuleAccess } from '../RequireModuleAccess.js';

const mockUseModuleAccess = vi.fn();
vi.mock('../../../hooks/useModuleAccess.js', () => ({
  useModuleAccess: () => mockUseModuleAccess(),
}));

afterEach(() => {
  cleanup();
  mockUseModuleAccess.mockReset();
});

function renderGate() {
  return render(
    React.createElement(
      RequireModuleAccess,
      { moduleKey: 'social-selling' },
      React.createElement('p', null, 'Conteúdo do módulo'),
    ),
  );
}

describe('RequireModuleAccess', () => {
  it('carregando mostra status acessível e não o conteúdo', () => {
    mockUseModuleAccess.mockReturnValue({
      grantedModules: [],
      isLoading: true,
      error: null,
      retry: () => {},
    });
    renderGate();
    expect(screen.getByRole('status', { name: /verificando acesso/i })).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
  });

  it('erro de verificação não vira "peça ao administrador" e oferece retry', () => {
    const retry = vi.fn();
    mockUseModuleAccess.mockReturnValue({
      grantedModules: [],
      isLoading: false,
      error: new Error('network'),
      retry,
    });
    renderGate();
    expect(screen.getByRole('alert')).toHaveTextContent(/não foi possível verificar/i);
    expect(screen.queryByText(/peça a um administrador/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /tentar novamente/i }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('sem concessão (sem erro) mantém o acesso restrito', () => {
    mockUseModuleAccess.mockReturnValue({
      grantedModules: [],
      isLoading: false,
      error: null,
      retry: () => {},
    });
    renderGate();
    expect(screen.getByText(/acesso restrito/i)).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
  });

  it('com concessão renderiza o conteúdo mesmo com erro residual de outra carga', () => {
    mockUseModuleAccess.mockReturnValue({
      grantedModules: ['social-selling'],
      isLoading: false,
      error: null,
      retry: () => {},
    });
    renderGate();
    expect(screen.getByText('Conteúdo do módulo')).toBeInTheDocument();
  });
});
