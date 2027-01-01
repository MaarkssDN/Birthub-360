/**
 * FIX-AUTH-43 (Nera 96, 20/12/2026): `RequireProductModule` é a guarda de
 * acesso por módulo ativado da organização e não tinha unitário próprio —
 * a FIX-AUTH-34 cobre o hook `useOrganizationModules`, não a guarda. Se o
 * carregamento liberasse o conteúdo, se um módulo desativado renderizasse
 * a tela ou se outro módulo ativo abrisse este, nenhum teste reprovaria.
 *
 * Hook real, só `api.get` mockado: fixa o comportamento da guarda
 * (inclusive o fail-open documentado do hook em falha da API e a org sem
 * save com todos ativos), não o backend de módulos nem HTTP real. O cache
 * em memória do hook exige `vi.resetModules()` + import dinâmico por caso.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { OrganizationModulesView } from '@/features/onboarding/organizationModules.api';

const getMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({
  api: { get: getMock },
}));

afterEach(() => {
  cleanup();
  getMock.mockReset();
});

function view(overrides: Partial<OrganizationModulesView> = {}): OrganizationModulesView {
  return {
    configured: true,
    onboardingCompleted: true,
    onboardingCompletedAt: null,
    activeModules: ['crm'],
    modules: [
      { key: 'core', label: 'Core', alwaysActive: true, active: false },
      { key: 'crm', label: 'CRM', alwaysActive: false, active: true },
      { key: 'voice', label: 'Voz', alwaysActive: false, active: false },
    ],
    ...overrides,
  };
}

async function renderGuard(module: string) {
  vi.resetModules();
  const { RequireProductModule } = await import('@/components/layout/RequireProductModule');
  return render(
    <RequireProductModule module={module}>
      <p>Conteúdo do módulo</p>
    </RequireProductModule>,
  );
}

describe('RequireProductModule', () => {
  it('não renderiza o conteúdo enquanto os módulos carregam', async () => {
    getMock.mockReturnValue(new Promise(() => {}));
    await renderGuard('crm');
    expect(screen.getByText('Verificando acesso...')).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
    expect(screen.queryByText('Módulo não ativado')).not.toBeInTheDocument();
  });

  it('renderiza o conteúdo quando o módulo está ativo na organização', async () => {
    getMock.mockResolvedValue(view());
    await renderGuard('crm');
    expect(await screen.findByText('Conteúdo do módulo')).toBeInTheDocument();
    expect(screen.queryByText('Módulo não ativado')).not.toBeInTheDocument();
  });

  it('bloqueia módulo desativado mesmo com outro módulo ativo', async () => {
    getMock.mockResolvedValue(view());
    await renderGuard('voice');
    expect(await screen.findByText('Módulo não ativado')).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
  });

  it('renderiza módulo alwaysActive mesmo com active false', async () => {
    getMock.mockResolvedValue(view());
    await renderGuard('core');
    expect(await screen.findByText('Conteúdo do módulo')).toBeInTheDocument();
  });

  it('org sem save (configured false) mantém todos os módulos acessíveis', async () => {
    getMock.mockResolvedValue(view({ configured: false, activeModules: [] }));
    await renderGuard('voice');
    expect(await screen.findByText('Conteúdo do módulo')).toBeInTheDocument();
    expect(screen.queryByText('Módulo não ativado')).not.toBeInTheDocument();
  });

  it('falha da API segue o fail-open documentado do hook e renderiza', async () => {
    getMock.mockRejectedValue(new Error('status 404'));
    await renderGuard('voice');
    expect(await screen.findByText('Conteúdo do módulo')).toBeInTheDocument();
  });
});
