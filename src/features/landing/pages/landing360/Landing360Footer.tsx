import type React from 'react';
import { Link } from 'react-router-dom';
import { BRAND } from '@/config/brand';
import type { HeroVariant } from '@/lib/analytics/conversionTelemetry';
import { B360FloatingNodes } from '../../components/CinematicFX.js';

interface Landing360FooterProps {
  showStickyBar: boolean;
  abVariant: HeroVariant;
  handleGoToLogin: () => void;
  handleSwitchAbVariant?: (variant: HeroVariant) => void;
  handleGoToLogin: React.MouseEventHandler<HTMLAnchorElement>;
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
      <div className="b360-ab-pill-dock" role="group" aria-label="Controle de Experimento A/B">
        <span className="font-mono text-[10px]"><span aria-hidden="true">🧪</span> Experimento A/B:</span>
          title="Variante A: Foco em Aceleração de Pipeline e Produtividade"
          Variante A (Aceleração)
        </button>
        <button
          type="button"
          className={`b360-ab-toggle-btn ${abVariant === 'B' ? 'active' : ''}`}
          onClick={() => handleSwitchAbVariant('B')}
          aria-pressed={abVariant === 'B'}
          title="Usar variante B"
        >
          Variante B
          title="Variante B: Foco em Multiplicação de Receita e Conversão"
          Variante B (Multiplicação)
        </button>
      </div>
    </div>
  );
}

export function Landing360Footer({
  showStickyBar,
  handleGoToLogin,
  handleOpenModal,
}: Landing360FooterProps) {
  return (
    <>
      {showStickyBar && (
        <aside className="b360-sticky-bar" aria-label="Ações rápidas">
          <div className="hidden sm:flex items-center gap-2">
            <img src={BRAND.logos.icon} alt="" aria-hidden="true" width={32} height={32} />
            <span className="text-xs font-bold text-[#0E7490] dark:text-[#00D4FF]">
              {BRAND.name}
            <BH360LogoMark size={20} decorative />
            <span className="text-xs font-bold text-slate-200">
              Birth Hub <strong className="text-[#FF2D9B]">360°</strong>
            </span>
          </div>
          <a href="#demonstracao" className="b360-sticky-cta-btn">
            Solicitar demonstração →
        <aside className="b360-sticky-bar" aria-label="Ações rápidas da página">
            <span aria-hidden="true"><BH360LogoMark size={20} /></span>
            <span className="text-xs font-bold text-slate-200">
              Birth Hub <strong className="text-[#FF2D9B]">360°</strong>
          <span className="hidden md:inline text-xs text-slate-300">
            {abVariant === 'B'
              ? 'Organize as vendas da sua equipe'
              : 'Inteligência comercial para a equipe de vendas'}
          </span>
          <a href="#demonstracao" className="b360-sticky-cta-btn" aria-label="Agendar demonstração gratuita">
            Agendar demonstração gratuita <span aria-hidden="true">→</span>
            Agendar Demonstração Gratuita <span aria-hidden="true">→</span>
          </a>
          <Link
            to="/login"
            onClick={handleGoToLogin}
            className="text-xs font-mono text-[#5F56AA] dark:text-[#67E8F9] hover:text-[#FF2D9B] underline whitespace-nowrap"
            className="text-xs font-mono text-slate-300 hover:text-[#00D4FF] underline"
            aria-label="Entrar na plataforma"
          >
            Entrar
          </Link>
        </aside>
      )}

      {/* Footer Institucional */}
      <footer className="b360-footer" aria-label="Rodapé">
        <span aria-hidden="true"><B360FloatingNodes variant="footer" /></span>
        <div className="b360-shell">
          <div className="b360-footer-grid">
            <div className="b360-footer-col brand">
              <div className="flex items-center gap-2.5 mb-3">
                <img
                  src={BRAND.logos.horizontal}
                  alt={BRAND.name}
                  width={168}
                  height={36}
                  className="h-9 w-auto"
                />
                <BH360LogoMark size={32} decorative />
                <span className="font-display font-extrabold text-lg b360-footer-wordmark">
                  Birth Hub <strong className="text-[#FF2D9B]">360°</strong>
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-4 max-w-sm">
                Dados que conectam. Inteligência que decide. Execução que acontece.
              </p>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono bg-slate-200/80 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700/60 text-[#0E7490] dark:text-[#67E8F9]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF]" aria-hidden="true" />
                <span>Isolamento multi-tenant (PostgreSQL RLS)</span>
                <span aria-hidden="true"><BH360LogoMark size={32} /></span>
                <span className="font-display font-extrabold text-lg b360-footer-wordmark">
                  Birth Hub <strong className="text-[#FF2D9B]">360°</strong>
                </span>
              <p className="text-xs text-slate-400 leading-relaxed mb-4 max-w-sm">
                Plataforma comercial que reúne CRM, cadências, WhatsApp e copiloto de apoio a
                negociações.
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono bg-slate-800/60 border border-slate-700/60 text-slate-300">
                <span>Isolamento de dados por organização</span>
              </div>
            </div>

            <nav className="b360-footer-col" aria-label="Plataforma comercial no rodapé">
              <h4>Plataforma comercial</h4>
            <div className="b360-footer-col">
              <h3>Plataforma</h3>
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
            <div className="b360-footer-col">
              <h3>Conectividade</h3>
              <ul>
                <li>
                  <span>Bitrix24 (conector disponível)</span>
                </li>
                <li>
                  <span>WhatsApp API (conector disponível)</span>
                </li>
                <li>
                  <span>VoiceHub Telefonia (conector disponível)</span>
                </li>
                <li>
                  <span>Webhooks & REST API</span>
                  <span>Bitrix24 (API oficial)</span>
                  <span>WhatsApp (API oficial)</span>
                  <span>Webhooks e API REST aberta</span>
                </li>
              </ul>
            </nav>

            <div className="b360-footer-col">
              <h4>Privacidade e Acesso</h4>
            <nav className="b360-footer-col" aria-label="Governança e privacidade no rodapé">
              <h4>Governança e privacidade</h4>
              <h3>Governança</h3>
              <ul>
                <li>
                  <Link to="/privacy" className="hover:text-[#00D4FF] transition-colors">
                    Política de privacidade
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-[#00D4FF] transition-colors">
                    Direitos do Titular (LGPD, Art. 18)
                  </Link>
                </li>
                <li>
                  <span>Sessões HttpOnly e controle por papel (RBAC)</span>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={handleGoToLogin}
                    className="hover:text-[#00D4FF] transition-colors"
                  >
                    Entrar na plataforma
                  </button>
                  <Link to="/privacy" className="hover:text-[#00D4FF] transition-colors">Direitos do titular (LGPD, art. 18)</Link>
                  <span>Sessão protegida</span>
                  <span>Auditoria e controle de acesso</span>
                </li>
              </ul>
            </nav>
          </div>
          <AbExperimentDock abVariant={abVariant} handleSwitchAbVariant={handleSwitchAbVariant} />

          <div className="b360-footer-bottom">
            <span>© 2026 {BRAND.name} · Todos os direitos reservados.</span>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span>Demonstrações na página utilizam dados simulados</span>
          <AbExperimentDock abVariant={abVariant} handleSwitchAbVariant={handleSwitchAbVariant} />
            <span>© 2026 Birth Hub 360°. Todos os direitos reservados.</span>
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>Isolamento por organização</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>Birth Hub 360°</span>
            <span>© 2026 Birth Hub 360° · Todos os direitos reservados.</span>
            <span>© <time dateTime={String(new Date().getFullYear())}>{new Date().getFullYear()}</time> Birth Hub 360° · Todos os direitos reservados.</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>Arquitetura Enterprise</span>
              <span>·</span>
              <span>Versão 2.4 Enterprise</span>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
