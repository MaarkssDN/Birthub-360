// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnboardingGate } from '@/components/layout/OnboardingGate.js';

const state = vi.hoisted(() => ({
  isAdmin: true,
  isPendingOnboarding: true as boolean | null,
  isLoading: false,
}));

vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ isAdmin: state.isAdmin }),
}));
vi.mock('@/hooks/useOrganizationModules.js', () => ({
  useOrganizationModules: () => ({
    isPendingOnboarding: state.isPendingOnboarding,
    isLoading: state.isLoading,
  }),
}));

function renderGate(path = '/app') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="*"
          element={
            <OnboardingGate>
              <div>CONTEUDO_APP</div>
            </OnboardingGate>
          }
        />
        <Route path="/setup" element={<div>TELA_SETUP</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('OnboardingGate (Agente 37 Suri)', () => {
  afterEach(() => {
    cleanup();
    state.isAdmin = true;
    state.isPendingOnboarding = true;
    state.isLoading = false;
  });

  it('ADMIN com onboarding pendente é forçado ao /setup', () => {
    renderGate('/app');
    expect(screen.getByText('TELA_SETUP')).toBeInTheDocument();
    expect(screen.queryByText('CONTEUDO_APP')).not.toBeInTheDocument();
  });

  it('não-ADMIN pendente não é gateado', () => {
    state.isAdmin = false;
    renderGate('/app');
    expect(screen.getByText('CONTEUDO_APP')).toBeInTheDocument();
  });

  it('ADMIN sem pendência vê o conteúdo', () => {
    state.isPendingOnboarding = false;
    renderGate('/app');
    expect(screen.getByText('CONTEUDO_APP')).toBeInTheDocument();
  });

  it('carregando não renderiza nada (sem flash de conteúdo nem redirect)', () => {
    state.isLoading = true;
    const { container } = renderGate('/app');
    expect(container.firstChild).toBeNull();
  });
});
