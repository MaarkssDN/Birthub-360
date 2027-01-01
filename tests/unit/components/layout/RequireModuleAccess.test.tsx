/**
 * FIX-AUTH-31 (Nera 96, 19/12/2026): `RequireModuleAccess` é a guarda viva da rota
 * top-level de Social Selling (`src/App.tsx`) e não tinha unitário — só o `RequireRole`
 * tinha. Se o carregamento ou uma falha de rede liberassem o conteúdo, ou se a concessão
 * de outro módulo abrisse este, o acesso direto por URL passaria sem teste reprovar.
 *
 * Hook real (`useModuleAccess`), só `moduleAccessApi.me` mockado: fixa o comportamento
 * fail-closed da guarda, não o backend de concessão nem HTTP real. O cache em memória do
 * hook exige `vi.resetModules()` + import dinâmico por caso.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';

const meMock = vi.hoisted(() => vi.fn());
vi.mock('@/features/module-access/moduleAccess.api', () => ({
  moduleAccessApi: { me: meMock },
}));

afterEach(() => {
  cleanup();
  meMock.mockReset();
});

async function renderGuard() {
  vi.resetModules();
  const { RequireModuleAccess } = await import('@/components/layout/RequireModuleAccess');
  return render(
    <RequireModuleAccess moduleKey="social-selling">
      <p>Conteúdo do módulo</p>
    </RequireModuleAccess>,
  );
}

describe('RequireModuleAccess', () => {
  it('não renderiza o conteúdo enquanto a concessão carrega', async () => {
    meMock.mockReturnValue(new Promise(() => {}));
    await renderGuard();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
    expect(screen.queryByText('Acesso Restrito')).not.toBeInTheDocument();
  });

  it('renderiza o conteúdo quando o módulo foi concedido ao usuário', async () => {
    meMock.mockResolvedValue({ grantedModules: ['social-selling'] });
    await renderGuard();
    expect(await screen.findByText('Conteúdo do módulo')).toBeInTheDocument();
  });

  it('bloqueia nomeando o módulo quando a concessão é de outro módulo', async () => {
    meMock.mockResolvedValue({ grantedModules: ['outro-modulo'] });
    await renderGuard();
    expect(await screen.findByText('Acesso Restrito')).toBeInTheDocument();
    expect(screen.getByText(/"Social Selling"/)).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
  });

  it('bloqueia sem nenhuma concessão', async () => {
    meMock.mockResolvedValue({ grantedModules: [] });
    await renderGuard();
    expect(await screen.findByText('Acesso Restrito')).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
  });

  it('falha ao buscar a concessão é fail-closed, nunca libera', async () => {
    meMock.mockRejectedValue(new Error('rede indisponível'));
    await renderGuard();
    expect(await screen.findByText('Acesso Restrito')).toBeInTheDocument();
    expect(screen.queryByText('Conteúdo do módulo')).not.toBeInTheDocument();
  });
});
