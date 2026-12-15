import { Menu, Moon, Sun, X } from 'lucide-react';
import type React from 'react';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** Topbar fixa da landing adaptativa (modo público e command center). */
import { BH360LogoMark } from './landing360.data.js';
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
  return (
    <header className="b360-topbar" aria-label="Cabeçalho principal">
      <div className="b360-shell">
        <div className="b360-toprow">
          <a href="#inicio" className="b360-brand" aria-label="Birth Hub 360">
            <span aria-hidden="true"><BH360LogoMark size={38} /></span>
            <span>
              Birth Hub <strong>360°</strong>
            </span>
          </a>

          {/* Seletor de Modo: Página Pública vs Command Center */}
          <nav className="b360-mode-switch" aria-label="Alternar modo de visualização">
            <button
              id="btn-public"
              type="button"
              className="b360-mode-btn"
              aria-pressed={viewMode === 'public'}
              onClick={() => handleSwitchView('public')}
            >
              Página pública
            </button>
            <button
              id="btn-command"
              type="button"
              className="b360-mode-btn"
              aria-pressed={viewMode === 'command'}
              onClick={() => handleSwitchView('command')}
            >
              Centro de comando
            </button>
          </nav>

          {/* Links de navegação desktop */}
          <nav className="b360-topnav" aria-label="Navegação principal">
            <a href="#destaques">11 módulos</a>
            <a href="#ia">IA Comercial</a>
            <a href="#provas-sociais">Confiança</a>
            <a href="#demonstracao">Agendar demonstração</a>
            <a href="#ecossistema">Integrações</a>
            <button
              type="button"
              onClick={handleOpenRoiSimulator}
              className="text-xs font-mono font-bold uppercase tracking-wider text-sky-600 dark:text-[#00D4FF] hover:text-[#FF2D9B] transition-colors"
            >
              Simular retorno
            </button>
          </nav>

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
              </a>
              <a href="#ecossistema" onClick={() => setMobileNavOpen(false)}>
                Integrações
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  handleOpenRoiSimulator();
                }}
              >
                Simular retorno
              </button>
            </nav>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              className={`p-2 rounded-full border transition-colors ${theme === 'dark' ? 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:text-[#00D4FF]' : 'border-slate-300/80 bg-white/90 text-slate-700 hover:text-sky-600 shadow-sm'}`}
              aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#FFC107]" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#0284c7] dark:text-[#00D4FF]" aria-hidden="true" />
              )}
            </button>

            <button className="b360-aurora b360-small" type="button" onClick={handleGoToLogin}>
              <span className="b360-aurora-inner">
                Acessar Plataforma <span aria-hidden="true">→</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
