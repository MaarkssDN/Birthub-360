// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CentralModulesHome } from '../../../../src/features/home/CentralModulesHome.js';

/**
 * Cobre o seletor de layouts (incluindo o badge "Pipeline" da Alternativa D
 * com classes de contraste corrigidas no fix de acessibilidade) e o Hub
 * Orbital (status "100% ONLINE"), garantindo que as linhas alteradas pelo
 * PR de correção de contraste permanecem renderizadas.
 */

const authState = vi.hoisted(() => ({ currentUser: null as { role: string } | null }));

vi.mock('../../../../src/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: authState.currentUser, isPending: false, signOut: vi.fn() }),
}));
vi.mock('../../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: authState.currentUser, isPending: false, signOut: vi.fn() }),
}));

vi.mock('../../../../src/lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));
vi.mock('../../../../src/lib/soundEffects', () => ({
  SoundFX: { play: vi.fn() },
}));

function renderHome(initialRoute = '/') {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <CentralModulesHome />
    </MemoryRouter>,
  );
}

describe('CentralModulesHome', () => {
  it('renderiza o cabeçalho e o badge Pipeline do layout flow no seletor de propostas', () => {
    renderHome();

    expect(screen.getByText(/Central de Módulos/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Alternativa D: Esteira de Ciclo de Vendas/i }),
    ).toBeInTheDocument();
    // 'Pipeline' aparece também como rótulo do botão; o badge é o <span>.
    expect(screen.getAllByText('Pipeline').some((el) => el.tagName === 'SPAN')).toBe(true);
  });

  it('alterna para o layout hub e exibe o status 100% ONLINE do nó central', () => {
    renderHome('/?layout=hub');

    expect(screen.getByText('100% ONLINE')).toBeInTheDocument();
    expect(screen.getByText(/Cluster Comercial & Receita/i)).toBeInTheDocument();
  });

  it('alterna para o layout flow via botão e persiste a escolha', () => {
    renderHome();

    fireEvent.click(
      screen.getByRole('button', { name: /Alternativa D: Esteira de Ciclo de Vendas/i }),
    );

    expect(window.localStorage.getItem('@birthhub:home-layout')).toBe('flow');
  });

  describe('Laboratório Visual (ferramenta interna de dev e design)', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      authState.currentUser = null;
    });

    it('fica oculto num build de produção sem VITE_ENABLE_VISUAL_LAB, mas os filtros continuam', () => {
      vi.stubEnv('DEV', false);
      authState.currentUser = { role: 'ADMIN' };
      renderHome();

      expect(screen.queryByText(/Laboratório Visual/i)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Alternativa D: Esteira de Ciclo de Vendas/i }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Filtros da Central de Módulos' })).toBeInTheDocument();
      expect(screen.getByLabelText('Filtrar módulos ou recursos')).toBeInTheDocument();
    });

    it('com VITE_ENABLE_VISUAL_LAB=true aparece só para ADMIN', () => {
      vi.stubEnv('DEV', false);
      vi.stubEnv('VITE_ENABLE_VISUAL_LAB', 'true');

      authState.currentUser = { role: 'SDR' };
      const { unmount } = renderHome();
      expect(screen.queryByText(/Laboratório Visual/i)).not.toBeInTheDocument();
      unmount();

      authState.currentUser = { role: 'ADMIN' };
      renderHome();
      expect(screen.getByText(/Laboratório Visual/i)).toBeInTheDocument();
    });
  });
});
