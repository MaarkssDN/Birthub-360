/**
 * FIX-AUTH-32 (Nera 96, 19/12/2026): `OnboardingGate` é a guarda viva que envolve
 * todo o `AppLayout` e não tinha unitário próprio — no teste do AppLayout ela é
 * mockada como passthrough. Se o carregamento liberasse o conteúdo, se um
 * não-ADMIN fosse forçado ao /setup ou se um ADMIN com onboarding pendente
 * escapasse do setup navegando direto, nenhum teste reprovaria.
 *
 * `useAuth`/`useOrganizationModules` mockados: fixa a decisão da guarda
 * (loading × pendente × ADMIN × já-no-setup), não a sessão real, o hook de
 * módulos nem o backend `/api/organization-modules`.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const useAuthMock = vi.hoisted(() => vi.fn());
const useOrganizationModulesMock = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => useAuthMock() }));
vi.mock('@/hooks/useOrganizationModules', () => ({
  useOrganizationModules: () => useOrganizationModulesMock(),
}));

import { OnboardingGate } from '@/components/layout/OnboardingGate';

afterEach(() => {
  cleanup();
  useAuthMock.mockReset();
  useOrganizationModulesMock.mockReset();
});

function LocationProbe() {
  return <p>rota:{useLocation().pathname}</p>;
}

function renderGate(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <OnboardingGate>
        <p>Conteúdo do app</p>
      </OnboardingGate>
    </MemoryRouter>,
  );
}

describe('OnboardingGate', () => {
  it('não renderiza o conteúdo enquanto os módulos carregam', () => {
    useAuthMock.mockReturnValue({ isAdmin: true });
    useOrganizationModulesMock.mockReturnValue({ isPendingOnboarding: true, isLoading: true });
    renderGate('/app');
    expect(screen.queryByText('Conteúdo do app')).not.toBeInTheDocument();
    expect(screen.getByText('rota:/app')).toBeInTheDocument();
  });

  it('força ADMIN com onboarding pendente para /setup', () => {
    useAuthMock.mockReturnValue({ isAdmin: true });
    useOrganizationModulesMock.mockReturnValue({ isPendingOnboarding: true, isLoading: false });
    renderGate('/app');
    // Após o redirect a guarda renderiza os filhos (a tela de setup no app
    // real); a prova do forçamento é a rota, não a ausência do conteúdo.
    expect(screen.getByText('rota:/setup')).toBeInTheDocument();
  });

  it('não redireciona em loop quem já está no /setup', () => {
    useAuthMock.mockReturnValue({ isAdmin: true });
    useOrganizationModulesMock.mockReturnValue({ isPendingOnboarding: true, isLoading: false });
    renderGate('/setup');
    expect(screen.getByText('Conteúdo do app')).toBeInTheDocument();
    expect(screen.getByText('rota:/setup')).toBeInTheDocument();
  });

  it('não força não-ADMIN ao setup mesmo com onboarding pendente', () => {
    useAuthMock.mockReturnValue({ isAdmin: false });
    useOrganizationModulesMock.mockReturnValue({ isPendingOnboarding: true, isLoading: false });
    renderGate('/app');
    expect(screen.getByText('Conteúdo do app')).toBeInTheDocument();
    expect(screen.getByText('rota:/app')).toBeInTheDocument();
  });

  it('libera ADMIN sem onboarding pendente', () => {
    useAuthMock.mockReturnValue({ isAdmin: true });
    useOrganizationModulesMock.mockReturnValue({ isPendingOnboarding: false, isLoading: false });
    renderGate('/app');
    expect(screen.getByText('Conteúdo do app')).toBeInTheDocument();
    expect(screen.getByText('rota:/app')).toBeInTheDocument();
  });
});
