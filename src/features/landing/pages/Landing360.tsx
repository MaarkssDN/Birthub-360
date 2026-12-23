import { useReducedMotion } from 'framer-motion';
import { ArrowUp, Loader2 } from 'lucide-react';

import type React from 'react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';

const LuxuryLandingPage = lazy(() =>
  import('../luxury/LuxuryLandingPage.js').then((m) => ({ default: m.LuxuryLandingPage })),
);

import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { SkipLink } from '@/components/a11y/index.js';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import {
  type HeroVariant,
  trackHeroRoiSimulatorOpened,
  trackHeroVariantImpression,
  trackHeroVariantSwitched,
} from '@/lib/analytics/conversionTelemetry';

import { SoundFX } from '@/lib/soundEffects';
import { SkipLink } from '@/components/a11y/index.js';

import {
  B360DataStreamCursor,
  B360ScrollProgress,
  useB360CardTilt,
  useB360MagneticAttraction,
  useB360ScrollParallax,
  useB360ScrollVelocityInertia,
  useB360SectionProgress,
} from '../components/CinematicFX.js';

import { PillarDetailModal } from '../components/PillarDetailModal.js';
import { RoiSimulatorModal } from '../components/RoiSimulatorModal.js';
import { Landing360CommandCenter } from './landing360/Landing360CommandCenter.js';
import { Landing360Footer } from './landing360/Landing360Footer.js';
import { Landing360Login } from './landing360/Landing360Login.js';
import { Landing360PublicPage } from './landing360/Landing360PublicPage.js';
import { Landing360Topbar } from './landing360/Landing360Topbar.js';
import { useLanding360Auth } from './landing360/useLanding360Auth.js';
import { useLanding360LeadForm } from './landing360/useLanding360LeadForm.js';
import './LandingAdaptive.css';
import './Landing360.css';
import './LandingCinematic.css';
import './LandingRegenerationV4.css';
import './LandingConversionV5.css';

export function Landing360({
  initialScreen = 'intro',
}: {
  initialScreen?: 'intro' | 'login';
} = {}) {
  const [activeScreen, setActiveScreen] = useState<'intro' | 'login'>(initialScreen);
  const [viewMode, setViewMode] = useState<'public' | 'command'>('public');
  const [activeModal, setActiveModal] = useState<{ title: string; desc: string } | null>(null);
  const [selectedPillarId, setSelectedPillarId] = useState<string | null>(null);
  const [isSimulatorOpen, setIsSimulatorOpen] = useState(false);
  const { currentUser, isPending: isAuthPending } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const publicScrollYRef = useRef(0);
  const publicReturnFocusRef = useRef<HTMLElement | null>(null);
  const publicReturnSelectorRef = useRef<string | null>(null);

  // Destino pós-autenticação: o ProtectedRoute envia `state.from` ao redirecionar para
  // /login; sem honrá-lo toda autenticação caía em /app e a rota originalmente pedida
  // (ex.: /app/crm?filtro=x) era perdida. Só caminhos internos são aceitos.
  const postLoginTarget = (() => {
    const from = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;
    if (!from?.pathname || !from.pathname.startsWith('/') || from.pathname.startsWith('//')) {
      return '/app';
    }
    return `${from.pathname}${from.search || ''}`;
  })();
  // Congela o alvo no mount: depois do primeiro navigate o state é limpo e o
  // fallback '/app' não deve sobrescrever o destino original num re-render.
  const postLoginTargetRef = useRef(postLoginTarget);

  // --- CRO & TESTES A/B (Variante A: Aceleração de Pipeline / Variante B: Multiplicação de Receita) ---
  const [abVariant, setAbVariant] = useState<HeroVariant>(() => {
    if (typeof window === 'undefined') return 'A';
    try {
      const qv = searchParams.get('variant')?.toUpperCase();
      if (qv === 'B' || qv === 'C') return qv as HeroVariant;
      if (qv === 'A') return 'A';
      const saved = sessionStorage.getItem('bh_landing_variant');
      if (saved === 'A' || saved === 'B' || saved === 'C') return saved as HeroVariant;
    } catch {}
    return 'A';
  });

  useEffect(() => {
    trackHeroVariantImpression(abVariant);
    try {
      sessionStorage.setItem('bh_landing_variant', abVariant);
    } catch {}
  }, [abVariant]);

  const handleSwitchAbVariant = (newVariant: HeroVariant) => {
    SoundFX.play('click');
    trackHeroVariantSwitched(abVariant, newVariant);
    setAbVariant(newVariant);
    try {
      sessionStorage.setItem('bh_landing_variant', newVariant);
    } catch {}
  };

  const lead = useLanding360LeadForm(abVariant);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const reduceMotion = useReducedMotion();
  useB360CardTilt([viewMode, activeScreen]);
  useB360ScrollParallax();
  useB360ScrollVelocityInertia(
    '.b360-hero-console, .b360-fanned-card, .b360-feature-card, .b360-problem-card, .b360-platform-card, .b360-flow-card, .b360-integration-card',
  );
  useB360MagneticAttraction(
    '.b360-integration-card, .b360-status-pill, .b360-neon-halo-btn, .b360-aurora',
    0.32,
    220,
  );
  const { isIntersecting: isProblemIntersecting } = useB360SectionProgress('problema');

  // Sincronizar o tema dinâmico no elemento raiz para que o toggle de modo claro/escuro funcione perfeitamente
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Sincronizar activeScreen com a rota ativa
  useEffect(() => {
    if (location.pathname === '/login') {
      setActiveScreen('login');
    } else if (location.pathname === '/' || location.pathname === '/welcome') {
      if (initialScreen === 'login') return;
      setActiveScreen('intro');
    }
  }, [location.pathname, initialScreen]);

  // Monitorar alteração de modo tela cheia
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleToggleFullscreen = async () => {
    SoundFX.play('confirm');
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        } else {
          auth.setErrorMessage('Seu navegador não oferece suporte para modo tela cheia.');
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        }
      }
    } catch {
      auth.setErrorMessage('Não foi possível alternar o modo tela cheia no navegador.');
    }
  };

  // Estado do botão flutuante de voltar ao topo
  const [showScrollTop, setShowScrollTop] = useState(false);
  const auth = useLanding360Auth({ navigate, postLoginTarget, searchParams });

  useEffect(() => {
    document.title = 'Birth Hub 360° · Operação Comercial Conectada';
  }, []);

  // Scroll reveals cinematográficos — IntersectionObserver adiciona .b360-reveal-in
  // conforme as seções entram na viewport (movimento só existe sob
  // prefers-reduced-motion: no-preference, definido no CSS).
  useEffect(() => {
    if (activeScreen !== 'intro' || !('IntersectionObserver' in window)) return;
    const root = document.querySelector('.b360-adaptive-landing');
    if (!root) return;

    const targets = root.querySelectorAll<HTMLElement>(
      '.b360-section, .b360-problem-card, .b360-platform-card, .b360-flow-card, .b360-ai-grid > div, .b360-integration-card, .b360-feature-card, .b360-module, .b360-final-cta',
    );
    if (targets.length === 0) return;

    targets.forEach((el) => {
      el.classList.add('b360-reveal');
    });
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('b360-reveal-in');
            entry.target.classList.remove('b360-reveal');
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    // Fallback para saltos de scroll (scrollTo/end, âncoras, find-in-page):
    // elementos que ficam acima da viewport sem nunca intersectar ficariam
    // ocultos para sempre — um listener passivo os revela ao passar.
    const revealPassed = () => {
      for (const el of targets) {
        if (!el.classList.contains('b360-reveal-in') && el.getBoundingClientRect().bottom < 0) {
          el.classList.add('b360-reveal-in');
          io.unobserve(el);
        }
      }
    };
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        revealPassed();
      });
    };
    revealPassed();
    window.addEventListener('scroll', onScroll, { passive: true });

    targets.forEach((el) => {
      io.observe(el);
    });
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [activeScreen, viewMode]);

  // Monitorar scroll para exibição do botão Voltar ao Topo
  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 400);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Redirecionamento se já autenticado
  useEffect(() => {
    if (currentUser) {
      void navigate(postLoginTargetRef.current, { replace: true });
    }
  }, [currentUser, navigate]);

  // Limpeza de estado de modais e simuladores em mudanças de rota
  useEffect(() => {
    setSelectedPillarId(null);
    setActiveModal(null);
    setIsSimulatorOpen(false);
  }, [location.pathname]);

  const handleGoToLogin = () => {
    SoundFX.play('confirm');
    setSelectedPillarId(null);
    setActiveModal(null);
    setIsSimulatorOpen(false);
    setActiveScreen('login');
    if (location.pathname !== '/login') {
      navigate('/login');
    }
    if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  };

  // CTA como Link: destino endereçável; onClick só som/limpeza/scroll.
  // Clique modificado (nova guia) não mexe no estado da aba atual.
  const isModifiedClick = (e: {
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    button: number;
  }) =>
    e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
  const handleLoginLinkClick = (e: React.MouseEvent) => {
    if (isModifiedClick(e)) return;
    SoundFX.play('confirm');
    setSelectedPillarId(null);
    setActiveModal(null);
    setIsSimulatorOpen(false);
    setActiveScreen('login');
    if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  };
  const handleBackHomeLinkClick = (e: React.MouseEvent) => {
    if (isModifiedClick(e)) return;
    SoundFX.play('click');
    setActiveScreen('intro');
  };

  const handleSwitchView = (mode: 'public' | 'command') => {
    SoundFX.play('click');
    if (mode === 'command' && viewMode === 'public') {
      publicScrollYRef.current = window.scrollY;
      const activeEl = document.activeElement as HTMLElement | null;
      publicReturnFocusRef.current = activeEl;
      if (activeEl?.id) {
        publicReturnSelectorRef.current = `#${CSS.escape(activeEl.id)}`;
      } else if (activeEl?.closest('#inicio') && activeEl.classList.contains('bh-n1-btn-secondary')) {
        publicReturnSelectorRef.current = '#inicio .bh-n1-btn-secondary';
      } else if (activeEl?.closest('.b360-topbar')) {
        publicReturnSelectorRef.current = '.b360-topbar .b360-topnav-btn[aria-pressed]';
      } else if (activeEl?.closest('#cenario-demonstrativo')) {
        publicReturnSelectorRef.current = '#cenario-demonstrativo .bh-n1-btn-secondary';
      } else {
        publicReturnSelectorRef.current = '#inicio .bh-n1-btn-secondary';
      }
      setViewMode('command');
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
      return;
    }

    if (mode === 'public' && viewMode === 'command') {
      const targetY = publicScrollYRef.current;
      const returnEl = publicReturnFocusRef.current;
      const selector = publicReturnSelectorRef.current;
      setViewMode('public');
      window.setTimeout(() => {
        if (typeof window.scrollTo === 'function') {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        }
        if (returnEl?.isConnected) {
          returnEl.focus({ preventScroll: true });
        } else if (selector) {
          document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
        }
      }, 90);
      return;
    }

    setViewMode(mode);
  };

  const handleOpenModal = (title: string, desc: string, pillarNum?: string) => {
    SoundFX.play('click');
    setSelectedPillarId(pillarNum ?? null);
    setActiveModal({ title, desc });
  };

  const handleCloseModal = () => {
    SoundFX.play('click');
    setSelectedPillarId(null);
    setActiveModal(null);
  };

  const handleOpenRoiSimulator = () => {
    SoundFX.play('click');
    trackHeroRoiSimulatorOpened(abVariant, 'landing_adaptive_hero');
    setIsSimulatorOpen(true);
  };

  useEffect(() => {
    if (activeScreen !== 'intro') return;
    document.title = 'Birth Hub 360° | Veja onde suas vendas travam e o que fazer a seguir';
    const host = window.location.hostname;
    const isPreviewHost = host === 'localhost' || host === '127.0.0.1';
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (isPreviewHost) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.name = 'robots';
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.content = 'noindex, nofollow';
    }
  }, [activeScreen]);

  const isLuxuryMode =
    searchParams.get('mode') === 'luxury' || searchParams.get('view') === 'luxury';
  if (isLuxuryMode && activeScreen === 'intro') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0D0D0D] flex items-center justify-center text-[#00D4FF] font-mono text-sm tracking-widest">
            INICIALIZANDO CENTRAL 360º...
          </div>
        }
      >
        <LuxuryLandingPage />
      </Suspense>
    );
  }

  if (isAuthPending) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center transition-colors ${
          theme === 'dark' ? 'bg-[#0D0D0D]' : 'bg-[#F4F7FB]'
        }`}
      >
        <Loader2 className="animate-spin text-[#00D4FF] w-10 h-10" />
      </div>
    );
  }

  return (
    <>
    <SkipLink />
    <main
      id="main-content"
      tabIndex={-1}
      className={`relative w-full min-h-screen overflow-x-clip font-sans selection:bg-[#FF2D9B]/30 selection:text-[#00D4FF] landing-neon-root transition-colors duration-300 ${
        theme === 'dark' ? 'bg-[#0D0D0D] text-slate-100' : 'bg-[#F4F7FB] text-slate-800'
      }`}
    >
      {activeScreen === 'intro' && viewMode === 'public' && <SkipLink />}
      {activeScreen === 'intro' && (
        <a href="#conteudo-principal" className="b360-skip-link">
          Pular para o conteúdo
        </a>
      )}
      {activeScreen === 'intro' && (
        <>
          <B360ScrollProgress />
          <B360DataStreamCursor />
        </>
      )}
      {/* ════════════════════════════════════════════════════════════════════
          TELA 1: LANDING ADAPTADA & COMMAND CENTER INTERATIVO
      ════════════════════════════════════════════════════════════════════ */}
      <div
        className={`b360-adaptive-landing ${theme === 'dark' ? 'dark' : 'light'} ${activeScreen === 'intro' ? 'block' : 'hidden'}`}
        data-theme={theme}
      >
        {/* Camada ambiente cinematográfica — orbes de cor + anel de órbita cônico 360° */}
        <div className="b360-ambient" aria-hidden="true">
          <div className="b360-orb b360-orb-a" />
          <div className="b360-orb b360-orb-b" />
          <div className="b360-orb b360-orb-c" />
          <div className="b360-orbit-ring" />
        </div>

        <Landing360Topbar
          viewMode={viewMode}
          theme={theme}
          toggleTheme={toggleTheme}
          mobileNavOpen={mobileNavOpen}
          setMobileNavOpen={setMobileNavOpen}
          handleGoToLogin={handleLoginLinkClick}
          handleSwitchView={handleSwitchView}
          handleOpenRoiSimulator={handleOpenRoiSimulator}
        />

        {/* MODO 1: PÁGINA PÚBLICA */}
        {viewMode === 'public' && (
          <Landing360PublicPage
            abVariant={abVariant}
            isProblemIntersecting={isProblemIntersecting}
            handleGoToLogin={handleLoginLinkClick}
            handleOpenRoiSimulator={handleOpenRoiSimulator}
            handleSwitchView={handleSwitchView}
            handleOpenModal={handleOpenModal}
            lead={lead}
          />
        )}

        {/* MODO 2: DEMONSTRAÇÃO INTERATIVA (NEGÓCIO #1042 + CENTRO DE COMANDO OPCIONAL) */}
        {viewMode === 'command' && (
          <Landing360CommandCenter
            handleOpenModal={handleOpenModal}
            onBackToPublic={() => handleSwitchView('public')}
          />
        )}

        <Landing360Footer
          showStickyBar={showScrollTop && viewMode === 'public' && activeScreen === 'intro'}
          abVariant={abVariant}
          handleGoToLogin={handleLoginLinkClick}
          handleSwitchAbVariant={handleSwitchAbVariant}
          handleOpenModal={handleOpenModal}
        />

        {/* Modal Editorial dos 11 Módulos e Pilares da Plataforma */}
        <PillarDetailModal
          isOpen={Boolean(activeModal || selectedPillarId)}
          pillarId={selectedPillarId}
          genericModal={activeModal}
          onClose={handleCloseModal}
          onProceedToLogin={handleGoToLogin}
          onOpenRoiSimulator={handleOpenRoiSimulator}
          theme={theme}
        />
      </div>

      {/* ════════════════════════════════════════════════════════════════════
          TELA 2: LOGIN — MODAL / TELA DE ACESSO CORPORATIVO (IMPECCABLE SPLIT-STAGE DESIGN)
      ════════════════════════════════════════════════════════════════════ */}
      <Landing360Login
        activeScreen={activeScreen}
        theme={theme}
        toggleTheme={toggleTheme}
        isFullscreen={isFullscreen}
        handleToggleFullscreen={handleToggleFullscreen}
        handleBackToHome={handleBackHomeLinkClick}
        postLoginTarget={postLoginTarget}
        auth={auth}
      />

      {/* ════════════════════════════════════════════════════════════════════
          BOTÃO FLUTUANTE VOLTAR AO TOPO (NEON FLOATING ACTION BUTTON)
      ════════════════════════════════════════════════════════════════════ */}
      {showScrollTop && activeScreen === 'intro' && (
        <a
          href="#main-content"
          onClick={() => SoundFX.play('click')}
          className="btn-floating-top"
          aria-label="Voltar ao topo da página"
          title="Voltar ao topo"
        >
          <ArrowUp className="w-5 h-5" />
        </a>
      )}
      {/* Modal Global do Simulador Executivo de Previsibilidade & ROI */}
      <RoiSimulatorModal
        isOpen={isSimulatorOpen}
        onClose={() => setIsSimulatorOpen(false)}
        onProceedToLogin={handleGoToLogin}
      />
    </main>
    </>
  );
}
