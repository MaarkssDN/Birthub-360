import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.js';
import { AppTopbar } from './AppTopbar.js';
import { OfflineBanner } from './OfflineBanner.js';
import { InstallBanner } from './InstallBanner.js';
import { SwUpdateBanner } from './SwUpdateBanner.js';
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
import { readShellStorage, writeShellStorage } from './safeStorage.js';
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

  // ── Jornada P01 (Agente 31): retorno com contexto preservado ──────────────
  // A rolagem de <main> é salva por rota em sessionStorage e restaurada ao voltar
  // a ela (botão Voltar do topbar, voltar do navegador, troca de módulo). Mudança
  // só de query (?lead=, ?q=, filtros) NÃO troca o pathname: o drawer de detalhe
  // e os filtros do board preservam a rolagem por construção — nada aqui os toca.
  // O salvamento é throttled por rAF; a restauração tenta de imediato e de novo
  // após 300 ms (conteúdo lazy ainda montando). Foco e document.title seguem a
  // skill better-accessibility: troca de rota move o foco para <main> e atualiza
  // o título — sem roubar foco em mudanças só de query.
  const mainRef = useRef<HTMLElement | null>(null);
  const scrollRafRef = useRef(0);
  // A pessoa pode rolar nos primeiros 300 ms após a navegação — o retry de 300 ms
  // NÃO pode sobrescrever a rolagem dela (corrida encontrada na verificação ao
  // vivo: o retry zerava um scroll feito logo após a troca de rota). O retry só
  // restaura se ninguém rolou desde a navegação.
  const userScrolledRef = useRef(false);
  const saveScroll = () => {
    const el = mainRef.current;
    if (!el) return;
    writeShellStorage('session', `@birthhub:scroll:${pathname}`, String(Math.round(el.scrollTop)));
  };
  const handleMainScroll = () => {
    userScrolledRef.current = true;
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      saveScroll();
    });
  };
  useEffect(() => {
    userScrolledRef.current = false;
    const saved = Number(readShellStorage('session', `@birthhub:scroll:${pathname}`) ?? 0);
    const el = mainRef.current;
    const restore = () => {
      if (el) el.scrollTop = Number.isFinite(saved) ? saved : 0;
    };
    restore();
    // Retry para conteúdo lazy ainda montando — só se a pessoa não rolou
    // por conta própria desde a navegação (ver userScrolledRef acima).
    const t = window.setTimeout(() => {
      if (!userScrolledRef.current) restore();
    }, 300);
    return () => window.clearTimeout(t);
    // activeTab deriva de pathname (ou da prop); a rolagem restaura só na troca de rota.
  }, [pathname]);
  useEffect(() => {
    // document.title é fonte única do useRouteFocusTitle (App), que conhece
    // overrides por pathname (id4168); aqui só o foco no <main>
    // (tabIndex={-1}) sem rolar a página: leitores de tela anunciam a nova
    // vista; quem navega por mouse não percebe mudança visual.
    // activeTab deriva de pathname — o foco só muda na troca de rota.
    mainRef.current?.focus({ preventScroll: true });
  }, [activeTab]);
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
      <InstallBanner />
      <SwUpdateBanner />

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
          <AppTopbar
            onOpenMobileNav={toggleMobileNav}
            mobileNavOpen={mobileNavOpen}
            activeTab={activeTab as TabType}
          />

          {/* id="main-content" + tabIndex={-1}: alvo do SkipLink (WCAG 2.4.1) entregue pelo
              Agente 34 em src/components/a11y/SkipLink.tsx (branch agente/34-accessibility-onda3,
              pendente de merge). Declarativo aqui para que, após o merge, o componente funcione
              sem nova alteração neste arquivo — ver handoff 31→00 sobre ordem de integração. */}
          <main
            id="main-content"
            ref={mainRef}
            onScroll={handleMainScroll}
            tabIndex={-1}
            className="bh-app-canvas relative flex-1 overflow-y-auto overflow-x-clip outline-none"
            className="bh-app-canvas relative flex-1 overflow-y-auto outline-none scroll-pb-[calc(8rem_+_env(safe-area-inset-bottom,0px))]"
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
            {/* Reserva inferior (id4424): os widgets fixos da borda inferior
                (AssistantsDock ~120px, VoiceCommandWidget, ModuleAgentWidget)
                cobriam o fim do conteúdo sem rolagem além dele para revelá-lo.
                pb de 8rem (128px ≥ 120px do dock) + safe-area no wrapper interno
                — padding no próprio contêiner de rolagem não é confiável entre
                navegadores — e scroll-pb equivalente no <main> para foco de
                teclado/âncora não pousar sob os widgets (WCAG 2.4.11). */}
            <PageTransition
              id={pathname}
              className="pb-[calc(8rem_+_env(safe-area-inset-bottom,0px))]"
            >
              {children}
            </PageTransition>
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
