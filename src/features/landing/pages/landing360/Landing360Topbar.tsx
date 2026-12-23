import { Menu, Moon, Sun, X } from 'lucide-react';
import type React from 'react';
import { BRAND } from '@/config/brand';
import { Link } from 'react-router-dom';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** Topbar fixa da landing adaptativa (modo público e command center). */
import { useScrollSpy } from '../../hooks/useScrollSpy.js';
import { BH360LogoMark } from './landing360.data.js';

// Ordem visual da navegação — mantida como está (decisão Violeta/Astra
// pendente sobre reordenar); o scrollspy usa a ordem do documento abaixo.
const NAV_LINKS = [
  { id: 'destaques', label: '11 módulos' },
  { id: 'ia', label: 'IA Comercial' },
  { id: 'provas-sociais', label: 'Casos & Métricas' },
  { id: 'demonstracao', label: 'Agendar Demo' },
  { id: 'ecossistema', label: 'Integrações' },
] as const;

// Ordem das seções em Landing360PublicPage (ecossistema antes de
// provas-sociais/demonstracao no documento).
const SCROLLSPY_SECTION_IDS = [
  'destaques',
  'ia',
  'ecossistema',
  'provas-sociais',
  'demonstracao',
] as const;
interface Landing360TopbarProps {
  viewMode: 'public' | 'command';
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleGoToLogin: React.MouseEventHandler<HTMLAnchorElement>;
  handleSwitchView: (mode: 'public' | 'command') => void;
  handleOpenRoiSimulator: () => void;
}

export function Landing360Topbar({
  viewMode,
  theme,
  toggleTheme,
  mobileNavOpen,
  setMobileNavOpen,
  handleGoToLogin,
  handleSwitchView,
  handleOpenRoiSimulator,
}: Landing360TopbarProps) {
  const { activeId, lockToSection } = useScrollSpy(SCROLLSPY_SECTION_IDS, {
    enabled: viewMode === 'public',
  });
  return (
    <header className="b360-topbar" aria-label="Cabeçalho principal">
      <div className="b360-shell">
        <div className="b360-toprow">
          {/* Assinatura horizontal oficial no desktop (sem redesenhar/recolorir); ícone >= 32px no mobile */}
          <a href="#inicio" className="b360-brand" aria-label={BRAND.name}>
            <span className="b360-brand-logo-wrap">
              <img
                src={BRAND.logos.horizontal}
                alt={BRAND.name}
                className="b360-brand-horizontal"
                width={185}
                height={50}
              />
            </span>
            <img
              src={BRAND.logos.icon}
              alt=""
              aria-hidden="true"
              className="b360-brand-icon-mobile"
              width={32}
              height={32}
            />
            <span className="b360-brand-text-mobile">
          <a href="#inicio" className="b360-brand" aria-label="Birth Hub 360">
            <span aria-hidden="true"><BH360LogoMark size={38} /></span>
            <BH360LogoMark size={38} decorative />
            <span>
              Birth Hub <strong>360°</strong>
            </span>
          </a>

          {/* Navegação desktop em uma linha */}
          <nav className="b360-topnav" aria-label="Navegação principal">
            <a
              href="#cenario-demonstrativo"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              Cenário demonstrativo
            </a>
            <a
              href="#ganhos"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              Ganhos
            </a>
            <a
              href="#destaques"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              11 módulos
            </a>
            <a
              href="#ecossistema"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              Integrações
            </a>
          {/* Seletor de Modo: Página Pública vs Command Center */}
          <nav className="b360-mode-switch" aria-label="Alternar modo de visualização">
            <button
              id="btn-public"
              type="button"
              className="b360-mode-btn"
              aria-pressed={viewMode === 'public'}
              onClick={() => handleSwitchView('public')}
              Página pública
            </button>
            <button
              id="btn-command"
              type="button"
              className="b360-mode-btn"
              aria-pressed={viewMode === 'command'}
              onClick={() => handleSwitchView('command')}
              Centro de comando
            </button>
          </nav>

          {/* Links de navegação desktop */}
            <a href="#destaques">11 módulos</a>
            <a href="#ia">IA Comercial</a>
            <a href="#provas-sociais">Confiança</a>
            <a href="#demonstracao">Agendar demonstração</a>
            <a href="#ecossistema">Integrações</a>
            <a href="#provas-sociais">Confiança & Segurança</a>
            <a href="#demonstracao">Agendar Demo</a>
            {NAV_LINKS.map(({ id, label }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={activeId === id ? 'location' : undefined}
                onClick={() => lockToSection(id)}
              >
                {label}
              </a>
            ))}
            <button
              type="button"
              onClick={handleOpenRoiSimulator}
              className="b360-topnav-btn"
            >
              Simulador
            </button>
            <button
              type="button"
              onClick={() => handleSwitchView(viewMode === 'command' ? 'public' : 'command')}
              aria-pressed={viewMode === 'command'}
              className="b360-topnav-btn"
            >
              {viewMode === 'command' ? 'Página pública' : 'Ver demo interativa'}
            </button>
          </nav>

          {/* Ações desktop + ação prioritária compacta no mobile */}
          <div className="b360-top-actions">
            <a href="#demonstracao" className="b360-top-cta-primary">
              Solicitar demonstração
            </a>
              Simular retorno
          {/* Navegação mobile (<720px) — o topnav desktop é ocultado via CSS */}
          <button
            type="button"
            className="b360-mobile-nav-toggle"
            aria-expanded={mobileNavOpen}
            aria-controls="b360-mobile-nav"
            aria-label={mobileNavOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            {mobileNavOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
          {mobileNavOpen && (
            <nav id="b360-mobile-nav" className="b360-mobile-nav" aria-label="Navegação móvel">
              <a href="#destaques" onClick={() => setMobileNavOpen(false)}>
                11 módulos
              </a>
              <a href="#ia" onClick={() => setMobileNavOpen(false)}>
                IA Comercial
              </a>
              <a href="#provas-sociais" onClick={() => setMobileNavOpen(false)}>
                Confiança
              </a>
              <a href="#demonstracao" onClick={() => setMobileNavOpen(false)}>
                Agendar demonstração
                Confiança & Segurança
                Agendar Demo
              </a>
              <a href="#ecossistema" onClick={() => setMobileNavOpen(false)}>
                Integrações
              </a>
              {NAV_LINKS.map(({ id, label }) => (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={activeId === id ? 'location' : undefined}
                  onClick={() => {
                    lockToSection(id);
                    setMobileNavOpen(false);
                  }}
                >
                  {label}
                </a>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  handleOpenRoiSimulator();
                }}
              >
                Simular retorno
                Simular ROI
              </button>
            </nav>
          )}

            <button
              type="button"
              onClick={toggleTheme}
              className="b360-theme-btn"
              className={`p-2 rounded-full border transition-colors ${theme === 'dark' ? 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:text-[#00D4FF]' : 'border-slate-300/80 bg-white/90 text-slate-700 hover:text-sky-600 shadow-sm'}`}
              aria-pressed={theme === 'dark'}
              aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#FFC107]" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#0E7490]" aria-hidden="true" />
                <Moon className="w-4 h-4 text-[#0284c7] dark:text-[#00D4FF]" aria-hidden="true" />
              )}
            </button>

            <button
              className="b360-login-btn"
              type="button"
              onClick={handleGoToLogin}
            >
              Entrar
            </button>

            <button
              type="button"
              className="b360-mobile-nav-toggle"
              aria-expanded={mobileNavOpen}
              aria-controls="b360-mobile-nav"
              aria-label={mobileNavOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              {mobileNavOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
            <Link to="/login" className="b360-aurora b360-small" onClick={handleGoToLogin}>
              <span className="b360-aurora-inner">
                Acessar Plataforma <span aria-hidden="true">→</span>
              </span>
            </Link>
          </div>
        </div>

        {/* Drawer mobile (< 1024px) */}
        {mobileNavOpen && (
          <nav id="b360-mobile-nav" className="b360-mobile-nav" aria-label="Navegação móvel">
            <a
              href="#cenario-demonstrativo"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Cenário demonstrativo
            </a>
            <a
              href="#ganhos"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Três ganhos comerciais
            </a>
            <a
              href="#destaques"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Catálogo dos 11 módulos
            </a>
            <a
              href="#ecossistema"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Integrações e segurança
            </a>
            <a
              href="#demonstracao"
              onClick={() => {
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Solicitar demonstração
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                handleOpenRoiSimulator();
              }}
            >
              Simulador de pipeline
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                handleSwitchView(viewMode === 'command' ? 'public' : 'command');
              }}
            >
              {viewMode === 'command' ? 'Voltar à página pública' : 'Ver demo interativa'}
            </button>
            <div className="b360-mobile-nav-foot">
              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                }}
              >
                {theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  handleGoToLogin();
                }}
              >
                Entrar
              </button>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
