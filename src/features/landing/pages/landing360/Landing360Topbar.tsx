import { Menu, Moon, Sun, X } from 'lucide-react';
import type React from 'react';
import { BRAND } from '@/config/brand';
import { useScrollSpy } from '@/features/landing/hooks/useScrollSpy';

interface Landing360TopbarProps {
  viewMode: 'public' | 'command';
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleGoToLogin: () => void;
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
  const { activeId, lockToSection } = useScrollSpy(
    ['cenario-demonstrativo', 'ganhos', 'destaques', 'ecossistema'],
    { enabled: viewMode === 'public' },
  );
  return (
    <header className="b360-topbar">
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
              Birth Hub <strong>360°</strong>
            </span>
          </a>

          {/* Navegação desktop em uma linha */}
          <nav className="b360-topnav" aria-label="Navegação principal">
            <a
              href="#cenario-demonstrativo"
              aria-current={activeId === 'cenario-demonstrativo' ? 'location' : undefined}
              onClick={() => {
                lockToSection('cenario-demonstrativo');
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              Cenário demonstrativo
            </a>
            <a
              href="#ganhos"
              aria-current={activeId === 'ganhos' ? 'location' : undefined}
              onClick={() => {
                lockToSection('ganhos');
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              Ganhos
            </a>
            <a
              href="#destaques"
              aria-current={activeId === 'destaques' ? 'location' : undefined}
              onClick={() => {
                lockToSection('destaques');
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              11 módulos
            </a>
            <a
              href="#ecossistema"
              aria-current={activeId === 'ecossistema' ? 'location' : undefined}
              onClick={() => {
                lockToSection('ecossistema');
                if (viewMode !== 'public') handleSwitchView('public');
              }}
            >
              Integrações
            </a>
            <button type="button" onClick={handleOpenRoiSimulator} className="b360-topnav-btn">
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

            <button
              type="button"
              onClick={toggleTheme}
              className="b360-theme-btn"
              aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#FFC107]" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#0E7490]" aria-hidden="true" />
              )}
            </button>

            <button className="b360-login-btn" type="button" onClick={handleGoToLogin}>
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
          </div>
        </div>

        {/* Drawer mobile (< 1024px) */}
        {mobileNavOpen && (
          <nav id="b360-mobile-nav" className="b360-mobile-nav" aria-label="Navegação móvel">
            <a
              href="#cenario-demonstrativo"
              aria-current={activeId === 'cenario-demonstrativo' ? 'location' : undefined}
              onClick={() => {
                lockToSection('cenario-demonstrativo');
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Cenário demonstrativo
            </a>
            <a
              href="#ganhos"
              aria-current={activeId === 'ganhos' ? 'location' : undefined}
              onClick={() => {
                lockToSection('ganhos');
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Três ganhos comerciais
            </a>
            <a
              href="#destaques"
              aria-current={activeId === 'destaques' ? 'location' : undefined}
              onClick={() => {
                lockToSection('destaques');
                if (viewMode !== 'public') handleSwitchView('public');
                setMobileNavOpen(false);
              }}
            >
              Catálogo dos 11 módulos
            </a>
            <a
              href="#ecossistema"
              aria-current={activeId === 'ecossistema' ? 'location' : undefined}
              onClick={() => {
                lockToSection('ecossistema');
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
