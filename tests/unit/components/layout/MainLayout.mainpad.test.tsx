// @vitest-environment jsdom
// Reserva inferior do shell (H30 id4424, Noa 31): os widgets fixos da borda
// inferior (AssistantsDock ~120px, VoiceCommandWidget, ModuleAgentWidget)
// cobriam o fim do conteúdo sem rolagem além dele para revelá-lo, e foco de
// teclado/âncora podia pousar sob eles (WCAG 2.4.11). O wrapper interno
// (PageTransition) reserva pb de 8rem (128px ≥ 120px do dock) + safe-area e
// o <main> declara scroll-pb equivalente.
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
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

const RESERVA = 'calc(8rem_+_env(safe-area-inset-bottom,0px))';

function renderMain() {
  return render(
    <MemoryRouter initialEntries={['/app/crm']}>
      <MainLayout>
        <div>CONTEUDO-DA-ROTA</div>
      </MainLayout>
    </MemoryRouter>,
  );
}

describe('MainLayout — reserva inferior sob os widgets fixos (id4424)', () => {
  it('<main> declara scroll-pb de 8rem + safe-area', () => {
    renderMain();
    const main = document.querySelector('#main-content') as HTMLElement;
    expect(main).not.toBeNull();
    expect(main.className).toContain(`scroll-pb-[${RESERVA}]`);
  });

  it('wrapper interno reserva pb de 8rem + safe-area abaixo do conteúdo', () => {
    renderMain();
    const conteudo = screen.getByText('CONTEUDO-DA-ROTA');
    const wrapper = conteudo.parentElement as HTMLElement;
    expect(wrapper.className).toContain(`pb-[${RESERVA}]`);
  });

  it('reserva é de 8rem (128px), acima dos ~120px ocupados pelo AssistantsDock', () => {
    renderMain();
    const main = document.querySelector('#main-content') as HTMLElement;
    const wrapper = screen.getByText('CONTEUDO-DA-ROTA').parentElement as HTMLElement;
    // 8rem = 128px ≥ bottom-4 (16px) + 2 botões h-12 (96px) + gap-2 (8px) = 120px.
    expect(main.className).toContain('8rem');
    expect(wrapper.className).toContain('8rem');
    expect(main.className).not.toContain('scroll-pb-0');
  });
});
