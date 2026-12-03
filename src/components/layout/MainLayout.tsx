import type { CSSProperties, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.js';
import { AppTopbar } from './AppTopbar.js';
import { OfflineBanner } from './OfflineBanner.js';
import { SkipLink } from '../a11y/index.js';
import { DataFlowLines } from '../ui/DataFlowLines.js';
import { VoiceCommandWidget } from '../ui/VoiceCommandWidget.js';
import { ModuleAgentWidget } from '../ui/ModuleAgentWidget.js';
import { AssistantsDock } from './AssistantsDock.js';
import { useNavigationState } from './hooks/useNavigationState.js';
import { MobileNavDrawer } from './MobileNavDrawer.js';
import { CommandPalette } from '../ui/CommandPalette.js';
import { Toaster } from '../ui/Toaster.js';
import { PageTransition } from './PageTransition.js';
import { deriveActiveTabFromPath } from './settingsPillarNav.js';
import type { TabType } from './tabMeta.js';
import { getActiveModuleId } from './moduleRegistry.js';
import { getModuleTheme } from './moduleThemes.js';
import { SidebarV2 } from './v2/SidebarV2.js';
import { isDesignV2Enabled, DESIGN_V2_FLAGS } from '../../config/feature-flags.js';

interface MainLayoutProps {
  children: ReactNode;
  activeTab?: string;
}

export function MainLayout({ children, activeTab: activeTabProp }: MainLayoutProps) {
  const { mobileNavOpen, toggleMobileNav, closeMobileNav } = useNavigationState();
  // App.tsx monta <MainLayout> sem `activeTab` — sem isto a Sidebar nunca marcava o item ativo
  // (nem expandia o grupo) e o Topbar caía sempre no meta de `dashboard`. Deriva de /app/<tab>/…;
  // a prop explícita continua tendo precedência. Exceção MEL-30/Onda 4 (revisão 24, achado A1):
  // /app/settings/pillars/<slug> resolve para `settings_<slug>` — sem isso o shell inteiro
  // (topbar, breadcrumbs, widget de agente) tratava o pilar como "Ajustes Globais".
  const { pathname } = useLocation();
  const activeTab = activeTabProp ?? deriveActiveTabFromPath(pathname);
  const activeModuleId = getActiveModuleId(pathname);
  const activeModuleTheme = getModuleTheme(activeModuleId);
  // design.newNavigation (Agente 31, Onda ONDA-DESIGN-PREMIUM): chrome premium
  // da navegação. Flag off → Sidebar v1 intacta (rollback instantâneo).
  const navigationV2 = isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_NAVIGATION);
  const domainAccent =
    /forecast|revenue|dashboard|analytics|pipeline|performance|metas|predictability/.test(activeTab)
      ? 'gold'
      : /copiloto|ai-suite|aisuite|agent|ai-hub/.test(activeTab)
        ? 'iris'
        : /prospect|market-intelligence|commercial-intelligence/.test(activeTab)
          ? 'cyan'
          : /automation|cadence/.test(activeTab)
            ? 'iris'
            : /voice|call|engagement/.test(activeTab)
              ? 'pink'
              : 'blue';

  return (
    <div className="relative flex flex-col h-screen h-[100dvh] w-full overflow-hidden bg-bg font-sans text-ink antialiased selection:bg-brand selection:text-on-brand">
      <SkipLink />
      <OfflineBanner />

      <div className="relative flex flex-1 min-h-0 w-full overflow-hidden">
        {/* Sidebar Desktop gerencia o proprio fixed e collapse */}
        {navigationV2 ? (
          <SidebarV2 activeTab={activeTab as TabType} />
        ) : (
          <Sidebar activeTab={activeTab as TabType} />
        )}

        {/* Drawer Mobile Desacoplado */}
        <MobileNavDrawer
          isOpen={mobileNavOpen}
          onClose={closeMobileNav}
          activeTab={activeTab as TabType}
        />

        {/* Conteudo Principal */}
        <div className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
          <AppTopbar onOpenMobileNav={toggleMobileNav} activeTab={activeTab as TabType} />

          {/* id="main-content" + tabIndex={-1}: alvo do SkipLink (WCAG 2.4.1) entregue pelo
              Agente 34 em src/components/a11y/SkipLink.tsx (branch agente/34-accessibility-onda3,
              pendente de merge). Declarativo aqui para que, após o merge, o componente funcione
              sem nova alteração neste arquivo — ver handoff 31→00 sobre ordem de integração. */}
          <main
            id="main-content"
            tabIndex={-1}
            className="bh-app-canvas relative flex-1 overflow-y-auto outline-none"
            data-module={activeModuleId}
            data-accent={domainAccent}
            data-page-accent={domainAccent}
            style={
              {
                '--page-accent': `var(--color-heading-${domainAccent})`,
                '--module-primary': activeModuleTheme.primaryColor,
                '--module-accent': activeModuleTheme.accentColor,
                '--module-gradient': activeModuleTheme.gradient,
                '--module-glow': activeModuleTheme.hoverGlow,
              } as CSSProperties
            }
          >
            <DataFlowLines />
            <PageTransition id={pathname}>{children}</PageTransition>
          </main>
        </div>
      </div>

      <VoiceCommandWidget />
      <ModuleAgentWidget activeTab={activeTab as TabType} />
      {/* Assistentes globais (Camada 3): Chatbook + Copiloto IA persistentes
          sobre qualquer workspace — estado preservado entre módulos. */}
      <AssistantsDock />
      <CommandPalette />
      <Toaster />
    </div>
  );
}
