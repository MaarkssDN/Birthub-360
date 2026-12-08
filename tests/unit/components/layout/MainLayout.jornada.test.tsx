// @vitest-environment jsdom
// Jornada P01 (Agente 31 — Noa): MainLayout preserva o contexto de retorno —
// document.title por rota, foco em <main> na troca de rota e restauração da
// rolagem por rota (sessionStorage). Mudança só de query (?lead=, filtros)
// não troca o pathname e, por construção, não toca a rolagem.
import { act, cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  document.title = '';
});

vi.mock('@/components/layout/Sidebar.js', () => ({
  Sidebar: () => <div data-testid="stub-sidebar" />,
}));
vi.mock('@/components/layout/v2/SidebarV2.js', () => ({
  SidebarV2: () => <div data-testid="stub-sidebar-v2" />,
}));
vi.mock('@/components/layout/AppTopbar.js', () => ({
  AppTopbar: () => <div data-testid="stub-topbar" />,
}));
vi.mock('@/components/layout/OfflineBanner.js', () => ({
  OfflineBanner: () => null,
}));
vi.mock('@/components/a11y/index.js', () => ({
  SkipLink: () => null,
}));
vi.mock('@/components/ui/DataFlowLines.js', () => ({
  DataFlowLines: () => null,
}));
vi.mock('@/components/ui/VoiceCommandWidget.js', () => ({
  VoiceCommandWidget: () => null,
}));
vi.mock('@/components/ui/ModuleAgentWidget.js', () => ({
  ModuleAgentWidget: () => null,
}));
vi.mock('@/components/layout/AssistantsDock.js', () => ({
  AssistantsDock: () => null,
}));
vi.mock('@/components/layout/MobileNavDrawer.js', () => ({
  MobileNavDrawer: () => null,
}));
vi.mock('@/components/ui/CommandPalette.js', () => ({
  CommandPalette: () => null,
}));
vi.mock('@/components/ui/Toaster.js', () => ({
  Toaster: () => null,
}));
vi.mock('@/components/layout/hooks/useNavigationState.js', () => ({
  useNavigationState: () => ({
    mobileNavOpen: false,
    toggleMobileNav: vi.fn(),
    closeMobileNav: vi.fn(),
  }),
}));

import { MainLayout } from '@/components/layout/MainLayout.js';

function renderMain(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MainLayout>
        <div style={{ height: '3000px' }}>CONTEUDO-DA-ROTA</div>
      </MainLayout>
    </MemoryRouter>,
  );
}

describe('MainLayout — retorno com contexto preservado (jornada P01)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('atualiza document.title com o rótulo da rota ao montar', () => {
    renderMain('/app/crm');
    expect(document.title).toBe('Pipeline CRM — Birth Hub 360°');
    expect(screen.getByText('CONTEUDO-DA-ROTA')).toBeInTheDocument();
  });

  it('restaura a rolagem salva da rota ao voltar a ela', () => {
    window.sessionStorage.setItem('@birthhub:scroll:/app/crm', '250');
    renderMain('/app/crm');
    const main = document.querySelector('#main-content') as HTMLElement;
    expect(main.scrollTop).toBe(250);
  });

  it('sem rolagem salva, começa no topo', () => {
    renderMain('/app/crm');
    const main = document.querySelector('#main-content') as HTMLElement;
    expect(main.scrollTop).toBe(0);
  });

  it('salva a rolagem da rota ao rolar (throttled por rAF)', () => {
    renderMain('/app/crm');
    const main = document.querySelector('#main-content') as HTMLElement;
    act(() => {
      main.scrollTop = 120;
      main.dispatchEvent(new Event('scroll'));
    });
    // O salvamento roda no próximo frame (requestAnimationFrame, mockado
    // pelos fake timers do vitest).
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(window.sessionStorage.getItem('@birthhub:scroll:/app/crm')).toBe('120');
  });

  it('move o foco para <main> na troca de rota', () => {
    renderMain('/app/crm');
    expect(document.activeElement?.id).toBe('main-content');
  });
});
