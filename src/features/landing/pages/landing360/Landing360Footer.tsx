import { Link } from 'react-router-dom';
import { BRAND } from '@/config/brand';
import type { HeroVariant } from '@/lib/analytics/conversionTelemetry';
import { B360FloatingNodes } from '../../components/CinematicFX.js';

interface Landing360FooterProps {
  showStickyBar: boolean;
  abVariant: HeroVariant;
  handleGoToLogin: () => void;
  handleSwitchAbVariant?: (variant: HeroVariant) => void;
  handleOpenModal: (title: string, desc: string, pillarNum?: string) => void;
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
            </span>
          </div>
          <a href="#demonstracao" className="b360-sticky-cta-btn">
            Solicitar demonstração →
          </a>
          <button
            type="button"
            onClick={handleGoToLogin}
            className="text-xs font-mono text-[#5F56AA] dark:text-[#67E8F9] hover:text-[#FF2D9B] underline whitespace-nowrap"
          >
            Entrar
          </button>
        </aside>
      )}

      {/* Footer Institucional */}
      <footer className="b360-footer">
        <B360FloatingNodes variant="footer" />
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
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-4 max-w-sm">
                Dados que conectam. Inteligência que decide. Execução que acontece.
              </p>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono bg-slate-200/80 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700/60 text-[#0E7490] dark:text-[#67E8F9]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF]" aria-hidden="true" />
                <span>Isolamento multi-tenant (PostgreSQL RLS)</span>
              </div>
            </div>

            <div className="b360-footer-col">
              <h4>Plataforma</h4>
              <ul>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Hub Comercial', 'Pipeline 360° e contas.', '01')
                    }
                  >
                    Pipeline & Contas
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Inteligência de Mercado', 'Enriquecimento B2B.', '02')
                    }
                  >
                    Inteligência de Mercado
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Orquestração de Vendas', 'Cadência e SLAs.', '03')
                    }
                  >
                    Orquestração de Vendas
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenModal('Inteligência Artificial', 'Copiloto de negociações.', '06')
                    }
                  >
                    Copiloto de IA
                  </button>
                </li>
              </ul>
            </div>

            <div className="b360-footer-col">
              <h4>Conectividade</h4>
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
                </li>
              </ul>
            </div>

            <div className="b360-footer-col">
              <h4>Privacidade e Acesso</h4>
              <ul>
                <li>
                  <Link to="/privacy" className="hover:text-[#00D4FF] transition-colors">
                    Política de Privacidade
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
                </li>
              </ul>
            </div>
          </div>

          <div className="b360-footer-bottom">
            <span>© 2026 {BRAND.name} · Todos os direitos reservados.</span>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span>Demonstrações na página utilizam dados simulados</span>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
