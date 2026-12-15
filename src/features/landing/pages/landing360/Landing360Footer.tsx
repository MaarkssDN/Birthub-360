import { Link } from 'react-router-dom';

import { type HeroVariant } from '@/lib/analytics/conversionTelemetry';

import { B360FloatingNodes } from '../../components/CinematicFX.js';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** Sticky Action Bar + Footer Institucional + Dock de Auditoria A/B. */
import { BH360LogoMark } from './landing360.data.js';
interface Landing360FooterProps {
  showStickyBar: boolean;
  abVariant: HeroVariant;
  handleGoToLogin: () => void;
  handleSwitchAbVariant: (variant: HeroVariant) => void;
  handleOpenModal: (title: string, desc: string, pillarNum?: string) => void;
}

interface AbExperimentDockProps {
  abVariant: HeroVariant;
  handleSwitchAbVariant: (variant: HeroVariant) => void;
}

/** Dock de Controle e Auditoria de Teste A/B (extraído: era renderizado em dois lugares idênticos). */
function AbExperimentDock({ abVariant, handleSwitchAbVariant }: AbExperimentDockProps) {
  return (
    <div className="flex items-center justify-center py-3 border-t border-slate-800/60 mb-4">
      <div className="b360-ab-pill-dock" role="group" aria-label="Experimento A/B">
        <span className="font-mono text-xs"><span aria-hidden="true">🧪 </span>Experimento A/B</span>
        <button
          type="button"
          className={`b360-ab-toggle-btn ${abVariant === 'A' ? 'active' : ''}`}
          onClick={() => handleSwitchAbVariant('A')}
          aria-pressed={abVariant === 'A'}
          title="Usar variante A"
        >
          Variante A
        </button>
        <button
          type="button"
          className={`b360-ab-toggle-btn ${abVariant === 'B' ? 'active' : ''}`}
          onClick={() => handleSwitchAbVariant('B')}
          aria-pressed={abVariant === 'B'}
          title="Usar variante B"
        >
          Variante B
        </button>
      </div>
    </div>
  );
}

export function Landing360Footer({
  showStickyBar,
  abVariant,
  handleGoToLogin,
  handleSwitchAbVariant,
  handleOpenModal,
}: Landing360FooterProps) {
  return (
    <>
      {showStickyBar && (
        <aside className="b360-sticky-bar" aria-label="Ações rápidas da página">
          <div className="hidden sm:flex items-center gap-2">
            <span aria-hidden="true"><BH360LogoMark size={20} /></span>
            <span className="text-xs font-bold text-slate-200">
              Birth Hub <strong className="text-[#FF2D9B]">360°</strong>
            </span>
          </div>
          <span className="hidden md:inline text-xs text-slate-300">
            {abVariant === 'B'
              ? 'Organize as vendas da sua equipe'
              : 'Inteligência comercial para a equipe de vendas'}
          </span>
          <a href="#demonstracao" className="b360-sticky-cta-btn" aria-label="Agendar demonstração gratuita">
            Agendar demonstração gratuita <span aria-hidden="true">→</span>
          </a>
          <button
            type="button"
            onClick={handleGoToLogin}
            className="text-xs font-mono text-slate-300 hover:text-[#00D4FF] underline"
            aria-label="Entrar na plataforma"
          >
            Entrar
          </button>
        </aside>
      )}
      {/* Footer Institucional */}
      <footer className="b360-footer" aria-label="Rodapé">
        <span aria-hidden="true"><B360FloatingNodes variant="footer" /></span>
        <div className="b360-shell">
          <div className="b360-footer-grid">
            <div className="b360-footer-col brand">
              <div className="flex items-center gap-2.5 mb-3">
                <span aria-hidden="true"><BH360LogoMark size={32} /></span>
                <span className="font-display font-extrabold text-lg b360-footer-wordmark">
                  Birth Hub <strong className="text-[#FF2D9B]">360°</strong>
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed mb-4 max-w-sm">
                Plataforma comercial que reúne CRM, cadências, WhatsApp e copiloto de apoio a
                negociações.
              </p>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono bg-slate-800/60 border border-slate-700/60 text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF]" aria-hidden="true" />
                <span>Isolamento de dados por organização</span>
              </div>
            </div>

            <nav className="b360-footer-col" aria-label="Plataforma comercial no rodapé">
              <h4>Plataforma comercial</h4>
              <ul>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Central comercial', 'Funil 360° e contas.', '01')
                    }
                  >
                    Funil e contas
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Inteligência de mercado', 'Enriquecimento de empresas.', '02')
                    }
                  >
                    Inteligência de mercado
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Orquestração de vendas', 'Cadências e próxima ação.', '03')
                    }
                  >
                    Orquestração de vendas
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Copiloto comercial', 'Copiloto de negociações.', '06')
                    }
                  >
                    Copiloto comercial
                  </button>
                </li>
              </ul>
            </nav>

            <nav className="b360-footer-col" aria-label="Conectividade e integrações no rodapé">
              <h4>Conectividade e integrações</h4>
              <ul>
                <li>
                  <span>Bitrix24 (API oficial)</span>
                </li>
                <li>
                  <span>WhatsApp (API oficial)</span>
                </li>
                <li>
                  <span>Webhooks e API REST aberta</span>
                </li>
              </ul>
            </nav>

            <nav className="b360-footer-col" aria-label="Governança e privacidade no rodapé">
              <h4>Governança e privacidade</h4>
              <ul>
                <li>
                  <Link to="/privacy" className="hover:text-[#00D4FF] transition-colors">
                    Política de privacidade
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-[#00D4FF] transition-colors">Direitos do titular (LGPD, art. 18)</Link>
                </li>
                <li>
                  <span>Sessão protegida</span>
                </li>
                <li>
                  <span>Auditoria e controle de acesso</span>
                </li>
              </ul>
            </nav>
          </div>
          <AbExperimentDock abVariant={abVariant} handleSwitchAbVariant={handleSwitchAbVariant} />

          <div className="b360-footer-bottom">
            <span>© 2026 Birth Hub 360°. Todos os direitos reservados.</span>
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>Isolamento por organização</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>Birth Hub 360°</span>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
