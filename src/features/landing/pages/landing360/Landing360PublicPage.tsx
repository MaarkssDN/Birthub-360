import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Layers,
  Lock,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type HeroVariant, trackHeroCtaPrimaryClick } from '@/lib/analytics/conversionTelemetry';
import {
  LANDING_DEMO_CONSENT_TEXT,
  LANDING_LEAD_EQUIPE_VALUES,
} from '@/shared/contracts/publicLead.constants';
import { LandingHero } from '../../components/hero-n1/index.js';
import { ADAPTIVE_INTEGRATIONS, ADAPTIVE_PILLARS, renderPillarIcon } from './landing360.data.js';
import type { UseLanding360LeadFormResult } from './useLanding360LeadForm.js';

interface Landing360PublicPageProps {
  abVariant: HeroVariant;
  isProblemIntersecting?: boolean;
  handleGoToLogin: () => void;
  handleOpenRoiSimulator: () => void;
  handleSwitchView: (mode: 'public' | 'command') => void;
  handleOpenModal: (title: string, desc: string, pillarNum?: string) => void;
  lead: UseLanding360LeadFormResult;
}

type ModuleCategory = 'all' | 'pipeline' | 'ai' | 'channels';
type IntegrationFilter = 'all' | 'active' | 'in_dev' | 'planned';

const MODULE_CATEGORY_MAP: Record<string, ModuleCategory> = {
  '01': 'pipeline',
  '02': 'pipeline',
  '04': 'pipeline',
  '05': 'pipeline',
  '06': 'ai',
  '07': 'ai',
  '03': 'channels',
  '08': 'channels',
  '09': 'channels',
  '10': 'channels',
  '11': 'channels',
};

const WORKFLOW_COMPARE = {
  before: {
    badge: 'Operação fragmentada',
    steps: [
      {
        time: '09:10',
        text: 'Proposta enviada por e-mail sem vínculo com a conversa de WhatsApp.',
      },
      {
        time: 'Dia 3',
        text: 'Decisor faz pergunta técnica; histórico fica espalhado entre abas e planilhas.',
      },
      {
        time: 'Dia 7',
        text: 'Negócio esfria sem alerta — a gestão só descobre no fechamento do mês.',
      },
    ],
  },
  after: {
    badge: 'Com Birth Hub 360° (cenário ilustrativo)',
    steps: [
      {
        time: '09:10',
        text: 'Bitrix24, WhatsApp e telefonia registram o contexto na mesma linha do tempo.',
      },
      {
        time: 'Dia 4',
        text: 'Alerta identifica proposta parada e aponta o motivo sem precisar caçar abas.',
      },
      {
        time: 'Ação',
        text: 'Copiloto sugere o próximo passo priorizado para o vendedor agir no mesmo dia.',
      },
    ],
  },
} as const;

export function Landing360PublicPage({
  abVariant,
  handleGoToLogin,
  handleOpenRoiSimulator,
  handleSwitchView,
  handleOpenModal,
  lead: {
    leadForm,
    setLeadForm,
    leadLoading,
    leadSubmitted,
    setLeadSubmitted,
    leadError,
    fieldErrors,
    clearFieldError,
    handleLeadSubmit,
  },
}: Landing360PublicPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const [scenarioApplied, setScenarioApplied] = useState(false);
  const [compareMode, setCompareMode] = useState<'after' | 'before'>('after');
  const [moduleCategory, setModuleCategory] = useState<ModuleCategory>('all');
  const [selectedModuleNum, setSelectedModuleNum] = useState<string>(ADAPTIVE_PILLARS[0].num);
  const [integrationFilter, setIntegrationFilter] = useState<IntegrationFilter>('all');

  const filteredPillars =
    moduleCategory === 'all'
      ? ADAPTIVE_PILLARS
      : ADAPTIVE_PILLARS.filter((p) => MODULE_CATEGORY_MAP[p.num] === moduleCategory);

  const activePreviewPillar =
    filteredPillars.find((p) => p.num === selectedModuleNum) ??
    filteredPillars[0] ??
    ADAPTIVE_PILLARS[0];

  const filteredIntegrations =
    integrationFilter === 'all'
      ? ADAPTIVE_INTEGRATIONS
      : ADAPTIVE_INTEGRATIONS.filter((i) => i.status === integrationFilter);

  const handleSpotlightMove = (e: React.MouseEvent<HTMLElement>) => {
    if (prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--spot-x', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--spot-y', `${y.toFixed(1)}%`);
  };

  const revealProps = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, amount: 0.15 },
        transition: { duration: 0.38, ease: [0.16, 1, 0.3, 1] as const },
      };

  return (
    <div id="conteudo-principal" className="b360-shell">
      {/* 1. PROPOSTA + RECORTE INTERATIVO DA DEMONSTRAÇÃO NA PRIMEIRA DOBRA */}
      <LandingHero
        abVariant={abVariant}
        onPrimaryCtaClick={() => trackHeroCtaPrimaryClick(abVariant, 'Solicitar demonstração')}
        onGoToLogin={handleGoToLogin}
        onOpenRoiSimulator={handleOpenRoiSimulator}
        onOpenCommandSandbox={() => handleSwitchView('command')}
      />

      <div className="b360-hairline-divider" aria-hidden="true" />

      {/* 2. DEMONSTRAÇÃO CURTA · COMPARATIVO INTERATIVO + COPILOTO SIMULADO */}
      <motion.section className="b360-section" id="cenario-demonstrativo" {...revealProps}>
        <div className="b360-ai-grid">
          <div>
            <div className="b360-eyebrow">CENÁRIO DEMONSTRATIVO · DADOS SIMULADOS</div>
            <h2 className="b360-section-title-cyan mb-4">
              Veja como o Birth Hub 360° destrava uma negociação parada.
            </h2>
            <p className="b360-section-subtitle mb-5">
              Compare a rotina fragmentada com o fluxo unificado em uma única tela — do sinal de
              estagnação até o próximo passo priorizado.
            </p>

            {/* Toggle interativo Antes vs Com Birth Hub 360° */}
            <div
              className="b360-compare-tabs"
              role="tablist"
              aria-label="Comparar rotina comercial"
            >
              {(
                [
                  { id: 'after', label: 'Com Birth Hub 360°' },
                  { id: 'before', label: 'Sem contexto unificado' },
                ] as const
              ).map((tab) => {
                const active = compareMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCompareMode(tab.id)}
                    className={`b360-compare-tab ${active ? 'is-active' : ''}`}
                  >
                    {active && (
                      <motion.span
                        layoutId={prefersReducedMotion ? undefined : 'b360-compare-pill'}
                        className="b360-compare-tab-bg"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.ol
                key={compareMode}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className={`b360-compare-list ${compareMode === 'before' ? 'is-before' : 'is-after'}`}
                aria-label={WORKFLOW_COMPARE[compareMode].badge}
              >
                {WORKFLOW_COMPARE[compareMode].steps.map((step) => (
                  <li key={step.time} className="b360-compare-item">
                    <span className="b360-compare-time tabular-nums">{step.time}</span>
                    <span className="b360-compare-text">{step.text}</span>
                  </li>
                ))}
              </motion.ol>
            </AnimatePresence>

            <div className="flex flex-wrap gap-3 mt-6">
              <button
                type="button"
                onClick={() => handleSwitchView('command')}
                className="bh-n1-btn-secondary"
              >
                <span>Ver demo interativa</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleOpenRoiSimulator}
                className="bh-n1-btn-secondary"
              >
                <span>Simular pipeline em risco</span>
              </button>
            </div>
          </div>

          <div
            className="b360-copilot-card b360-spotlight-surface"
            onMouseMove={handleSpotlightMove}
          >
            <div className="b360-copilot-top">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#00D4FF]" aria-hidden="true" />
                <span>DIRETRIZ COMERCIAL</span>
              </div>
              <small>Exemplo com dados simulados</small>
            </div>
            <div className="b360-copilot-deal-info">
              <span className="b360-copilot-deal-tag tabular-nums">
                OPORTUNIDADE #1042 · SIMULAÇÃO
              </span>
              <h3>Proposta parada há 4 dias após reunião técnica.</h3>
              <p className="b360-copilot-deal-desc">
                <strong>Motivo identificado:</strong> proposta comercial de{' '}
                <strong className="tabular-nums">R$ 145.000</strong> enviada sem registro de retorno
                do decisor técnico no WhatsApp ou por telefone.
              </p>
            </div>
            <div className="b360-suggestion-box">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E7490] dark:text-[#00D4FF] mb-1">
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Próxima ação sugerida:</span>
              </div>
              <p>
                Retomar contato com o decisor técnico, confirmar eventuais dúvidas de escopo e
                agendar alinhamento curto para destravar a aprovação.
              </p>
            </div>
            <div className="b360-copilot-actions">
              <button
                type="button"
                onClick={() => setScenarioApplied((prev) => !prev)}
                className={`b360-copilot-apply-btn ${scenarioApplied ? 'is-applied' : ''}`}
              >
                <span>
                  {scenarioApplied ? 'Ação aplicada na simulação ✓' : 'Aplicar na simulação'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              {scenarioApplied && (
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-2.5 text-[11px] font-mono text-[#0E7490] dark:text-[#67E8F9]"
                >
                  Ação registrada apenas neste cenário ilustrativo — nenhum dado real foi alterado.
                </p>
              )}
            </div>
          </div>
        </div>
      </motion.section>

      <div className="b360-hairline-divider" aria-hidden="true" />

      {/* 3. TRÊS GANHOS COMERCIAIS */}
      <motion.section className="b360-section" id="ganhos" {...revealProps}>
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">TRÊS GANHOS COMERCIAIS</div>
          <h2>Menos tempo caçando contexto, mais foco no que fecha.</h2>
          <p>O Birth Hub 360° reúne histórico, alertas e prioridades no fluxo diário de vendas.</p>
        </div>

        <div className="b360-platform-grid">
          <article
            className="b360-platform-card b360-spotlight-surface b360-gain-cyan"
            onMouseMove={handleSpotlightMove}
          >
            <div className="b360-gain-accent" aria-hidden="true" />
            <div className="b360-gain-head">
              <div className="b360-platform-icon bg-[#00D4FF]/10 text-[#0E7490] dark:text-[#00D4FF] border border-[#00D4FF]/30">
                <Layers className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="b360-gain-num tabular-nums">01</span>
            </div>
            <h3>Todo o histórico em um só lugar</h3>
            <p>
              CRM, conversas de WhatsApp e ligações ficam na mesma linha do tempo da conta. Nenhum
              vendedor precisa recomeçar o atendimento do zero na troca de responsável.
            </p>
          </article>

          <article
            className="b360-platform-card b360-spotlight-surface b360-gain-pink"
            onMouseMove={handleSpotlightMove}
          >
            <div className="b360-gain-accent" aria-hidden="true" />
            <div className="b360-gain-head">
              <div className="b360-platform-icon bg-[#FF2D9B]/10 text-[#A21CAF] dark:text-[#FF2D9B] border border-[#FF2D9B]/30">
                <TrendingUp className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="b360-gain-num tabular-nums">02</span>
            </div>
            <h3>Gargalos visíveis antes de perder a meta</h3>
            <p>
              Identifique propostas paradas, atrasos de retorno e etapas lentas enquanto ainda dá
              tempo de agir — sem depender de planilhas fechadas no fim do mês.
            </p>
          </article>

          <article
            className="b360-platform-card b360-spotlight-surface b360-gain-gold"
            onMouseMove={handleSpotlightMove}
          >
            <div className="b360-gain-accent" aria-hidden="true" />
            <div className="b360-gain-head">
              <div className="b360-platform-icon bg-[#FFC107]/10 text-[#92400E] dark:text-[#FFC107] border border-[#FFC107]/30">
                <Compass className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="b360-gain-num tabular-nums">03</span>
            </div>
            <h3>Próximo passo claro para cada vendedor</h3>
            <p>
              Regras de acompanhamento e sugestões contextuais mostram quais negociações exigem
              contato hoje, reduzindo oportunidades esquecidas no funil.
            </p>
          </article>
        </div>
      </motion.section>

      <div className="b360-hairline-divider" aria-hidden="true" />

      {/* CATÁLOGO EXPANSÍVEL, FILTRÁVEL E COM PAINEL DE PRÉVIA INTERATIVA (MASTER-DETAIL) */}
      <motion.section id="destaques" className="b360-section" {...revealProps}>
        <details className="b360-modules-accordion">
          <summary className="b360-modules-summary">
            <div>
              <span className="b360-eyebrow">ARQUITETURA MODULAR</span>
              <h2>Explorar os 11 módulos do Birth Hub 360°</h2>
              <p className="b360-modules-summary-sub">
                8 pilares comerciais + 3 módulos complementares (ative apenas o que sua operação
                precisa).
              </p>
            </div>
            <span className="b360-modules-toggle-pill">
              <span>Ver catálogo</span>
              <ChevronDown className="w-4 h-4 b360-modules-chevron" aria-hidden="true" />
            </span>
          </summary>

          <div className="b360-filter-bar" role="group" aria-label="Filtrar módulos por área">
            {(
              [
                { id: 'all', label: 'Todos (11)' },
                { id: 'pipeline', label: 'Pipeline & Receita (4)' },
                { id: 'ai', label: 'IA & Automação (2)' },
                { id: 'channels', label: 'Canais & Operação (5)' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={moduleCategory === cat.id}
                onClick={() => setModuleCategory(cat.id)}
                className={`b360-filter-pill ${moduleCategory === cat.id ? 'is-active' : ''}`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="b360-modules-workbench">
            {/* Lista compacta selecionável */}
            <div className="b360-modules-list">
              {filteredPillars.map((pillar) => {
                const isSelected = activePreviewPillar.num === pillar.num;
                return (
                  <button
                    key={pillar.num}
                    type="button"
                    data-pillar={pillar.num}
                    className={`b360-module-card-btn ${isSelected ? 'is-selected' : ''}`}
                    aria-pressed={isSelected}
                    onMouseEnter={() => setSelectedModuleNum(pillar.num)}
                    onClick={() => {
                      setSelectedModuleNum(pillar.num);
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        handleOpenModal(pillar.modalTitle, pillar.modalDesc, pillar.num);
                      }
                    }}
                    aria-label={`Selecionar módulo ${pillar.num}: ${pillar.title}`}
                  >
                    <div className="b360-module-card-top">
                      <span className="b360-module-num tabular-nums">{pillar.num}</span>
                      <span className="b360-module-icon">{renderPillarIcon(pillar.num)}</span>
                    </div>
                    <h3>{pillar.title}</h3>
                    <p>{pillar.desc}</p>
                    <span className="b360-module-card-link lg:hidden">
                      Ver detalhes <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Painel de prévia interativa (desktop) */}
            <aside
              className="b360-module-preview"
              aria-label={`Prévia do módulo ${activePreviewPillar.title}`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activePreviewPillar.num}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="b360-module-preview-inner"
                >
                  <div className="b360-module-preview-top">
                    <span className="b360-module-preview-badge tabular-nums">
                      MÓDULO {activePreviewPillar.num} · {activePreviewPillar.tag}
                    </span>
                    <span className="b360-module-preview-icon">
                      {renderPillarIcon(activePreviewPillar.num)}
                    </span>
                  </div>
                  <h3>{activePreviewPillar.modalTitle}</h3>
                  <p className="b360-module-preview-desc">{activePreviewPillar.modalDesc}</p>
                  <div className="b360-module-preview-kpi">
                    <span className="b360-module-preview-kpi-label">
                      {activePreviewPillar.kpiPrefix}
                    </span>
                    <strong className="tabular-nums">{activePreviewPillar.kpi}</strong>
                  </div>
                  <div className="b360-module-preview-actions">
                    <button
                      type="button"
                      className="bh-n1-btn-primary"
                      onClick={() =>
                        handleOpenModal(
                          activePreviewPillar.modalTitle,
                          activePreviewPillar.modalDesc,
                          activePreviewPillar.num,
                        )
                      }
                    >
                      <span>Abrir visão completa</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </motion.div>
              </AnimatePresence>
            </aside>
          </div>
        </details>
      </motion.section>

      <div className="b360-hairline-divider" aria-hidden="true" />

      {/* 4. INTEGRAÇÕES E SEGURANÇA (CLEAN + BADGES DE ALTO CONTRASTE + FILTRO) */}
      <motion.section className="b360-section" id="ecossistema" {...revealProps}>
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">INTEGRAÇÕES E SEGURANÇA</div>
          <h2>Conectado ao seu ecossistema, com transparência de status.</h2>
          <p>
            Diferenciamos claramente conectores disponíveis na plataforma, em homologação e
            planejados.
          </p>
        </div>

        <div
          className="b360-filter-bar b360-filter-bar-center"
          role="group"
          aria-label="Filtrar integrações por status"
        >
          {(
            [
              { id: 'all', label: 'Todas (9)' },
              { id: 'active', label: 'Disponíveis (4)' },
              { id: 'in_dev', label: 'Em homologação (3)' },
              { id: 'planned', label: 'Planejadas (2)' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={integrationFilter === f.id}
              onClick={() => setIntegrationFilter(f.id)}
              className={`b360-filter-pill ${integrationFilter === f.id ? 'is-active' : ''}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="b360-integrations">
          {filteredIntegrations.map((integ) => (
            <article
              key={integ.name}
              className="b360-integration-card b360-spotlight-surface"
              onMouseMove={handleSpotlightMove}
            >
              <div className="b360-integration-header">
                <div className="b360-integration-title">
                  <span className="b360-integ-icon-badge" aria-hidden="true">
                    <img src={integ.icon} alt="" width={24} height={24} />
                  </span>
                  <h3>{integ.name}</h3>
                </div>
                <span className={`b360-status-pill ${integ.status}`}>
                  {integ.status === 'active' && (
                    <span className="b360-status-dot green" aria-hidden="true" />
                  )}
                  {integ.status === 'in_dev' && (
                    <span className="b360-status-dot amber" aria-hidden="true" />
                  )}
                  {integ.status === 'planned' && (
                    <span className="b360-status-dot slate" aria-hidden="true" />
                  )}
                  <span>{integ.statusLabel}</span>
                </span>
              </div>
              <p>{integ.desc}</p>
            </article>
          ))}
        </div>

        {/* Controles de segurança em grade 2×2 limpa */}
        <div
          id="seguranca"
          className="b360-security-grid mt-8"
          aria-label="Controles de segurança e privacidade da arquitetura"
        >
          <div className="b360-security-card">
            <span className="b360-security-icon text-[#0E7490] dark:text-[#00D4FF]">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <strong>Criptografia em trânsito e em repouso</strong>
              <p>Tráfego protegido por HTTPS/TLS e credenciais cifradas com AES-256-GCM.</p>
            </div>
          </div>
          <div className="b360-security-card">
            <span className="b360-security-icon text-[#6D28D9] dark:text-[#8B7DFF]">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <strong>Isolamento multi-tenant no banco</strong>
              <p>Separação de dados por organização diretamente via PostgreSQL RLS.</p>
            </div>
          </div>
          <div className="b360-security-card">
            <span className="b360-security-icon text-[#A21CAF] dark:text-[#FF2D9B]">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <strong>Privacidade e direitos do titular (LGPD)</strong>
              <p>Registro de consentimento e canal público dedicado para solicitações (Art. 18).</p>
            </div>
          </div>
          <div className="b360-security-card">
            <span className="b360-security-icon text-[#92400E] dark:text-[#FFC107]">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <strong>Controle de acesso e sessões</strong>
              <p>Permissões por papel (RBAC) e sessões autenticadas em cookies HttpOnly.</p>
            </div>
          </div>
        </div>
      </motion.section>

      <div className="b360-hairline-divider" aria-hidden="true" />

      {/* 5. FORMULÁRIO UNIFICADO: SOLICITAR DEMONSTRAÇÃO */}
      <motion.section className="b360-lead-capture-wrapper" id="demonstracao" {...revealProps}>
        <div className="b360-lead-card">
          <div className="b360-lead-grid">
            <div>
              <div className="b360-eyebrow">PEDIDO DE CONTATO</div>
              <h2 className="b360-lead-title mb-3">Solicitar demonstração</h2>
              <p className="b360-lead-subtitle mb-6">
                Este formulário registra um <strong>pedido de contato</strong> — não é uma reserva
                automática em agenda. Nossa equipe retorna pelos dados informados para combinar o
                melhor horário.
              </p>

              {typeof window !== 'undefined' &&
                (window.location.hostname === 'localhost' ||
                  window.location.hostname === '127.0.0.1') && (
                  <p
                    role="note"
                    className="mb-5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-mono text-[#92400E] dark:text-[#FCD34D]"
                  >
                    Ambiente de prévia local: o envio só é confirmado se o servidor de e-mail (SMTP)
                    estiver configurado. Nenhum contato real é disparado em modo de prévia.
                  </p>
                )}

              <div className="space-y-3.5 mb-6">
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 text-[#0E7490] dark:text-[#00D4FF] text-xs font-bold"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  <div>
                    <strong className="text-xs font-bold text-[#0E7490] dark:text-[#67E8F9] block">
                      Demonstração aplicada ao seu funil
                    </strong>
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      Mostramos o fluxo real da plataforma usando os canais que sua equipe utiliza.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pink-500/20 text-[#A21CAF] dark:text-[#FF2D9B] text-xs font-bold"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  <div>
                    <strong className="text-xs font-bold text-[#A21CAF] dark:text-[#F472B6] block">
                      Coleta mínima de dados
                    </strong>
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      Apenas os dados essenciais para retornar seu contato, conforme nossa Política
                      de Privacidade.
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-xs text-[#0E7490] dark:text-[#67E8F9] flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Já tem conta? </span>
                <button
                  type="button"
                  onClick={handleGoToLogin}
                  className="underline font-semibold hover:text-[#FF2D9B]"
                >
                  Entrar na plataforma
                </button>
              </div>
            </div>

            {/* Bloco do Formulário ou Confirmação */}
            <div>
              {leadSubmitted ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="text-center py-8 space-y-4 rounded-2xl bg-white dark:bg-[#0D0D0D] p-6 border border-emerald-500/40"
                >
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                  </div>
                  <h3 className="text-xl font-bold text-[#0E7490] dark:text-[#00D4FF]">
                    Solicitação recebida
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed max-w-sm mx-auto">
                    Registramos seu pedido de contato para <strong>{leadForm.email}</strong>. Nossa
                    equipe retornará pelo e-mail informado
                    {leadForm.whatsapp.trim() !== '' ? ' ou WhatsApp' : ''} para combinar a
                    demonstração.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setLeadSubmitted(false)}
                      className="text-xs font-mono text-[#5F56AA] dark:text-[#67E8F9] hover:text-[#FF2D9B] underline"
                    >
                      Enviar outra solicitação
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleLeadSubmit} noValidate className="space-y-3.5">
                  <input
                    type="text"
                    name="website"
                    value={leadForm.website ?? ''}
                    onChange={(e) => setLeadForm({ ...leadForm, website: e.target.value })}
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="hidden"
                  />
                  <div className="mb-2">
                    <h3 className="text-base font-bold text-[#0E7490] dark:text-[#00D4FF]">
                      Dados para contato
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Campos com * são obrigatórios.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="lead-nome"
                      className="block text-xs font-mono text-slate-700 dark:text-slate-200 mb-1"
                    >
                      Nome completo *
                    </label>
                    <input
                      id="lead-nome"
                      type="text"
                      required
                      autoComplete="name"
                      aria-invalid={Boolean(fieldErrors.nome)}
                      aria-describedby={fieldErrors.nome ? 'lead-nome-error' : undefined}
                      value={leadForm.nome}
                      onChange={(e) => {
                        setLeadForm({ ...leadForm, nome: e.target.value });
                        clearFieldError('nome');
                      }}
                      placeholder="Ex: Mariana Albuquerque"
                      className="b360-form-input"
                    />
                    {fieldErrors.nome && (
                      <p
                        id="lead-nome-error"
                        className="mt-1 text-[11px] font-mono text-red-600 dark:text-red-400"
                      >
                        {fieldErrors.nome}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="lead-email"
                      className="block text-xs font-mono text-slate-700 dark:text-slate-200 mb-1"
                    >
                      E-mail corporativo *
                    </label>
                    <input
                      id="lead-email"
                      type="email"
                      required
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'lead-email-error' : undefined}
                      value={leadForm.email}
                      onChange={(e) => {
                        setLeadForm({ ...leadForm, email: e.target.value });
                        clearFieldError('email');
                      }}
                      placeholder="voce@suaempresa.com.br"
                      className="b360-form-input"
                    />
                    {fieldErrors.email && (
                      <p
                        id="lead-email-error"
                        className="mt-1 text-[11px] font-mono text-red-600 dark:text-red-400"
                      >
                        {fieldErrors.email}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="lead-whatsapp"
                      className="block text-xs font-mono text-slate-700 dark:text-slate-200 mb-1"
                    >
                      WhatsApp com DDD (opcional)
                    </label>
                    <input
                      id="lead-whatsapp"
                      type="tel"
                      autoComplete="tel"
                      aria-invalid={Boolean(fieldErrors.whatsapp)}
                      aria-describedby={fieldErrors.whatsapp ? 'lead-whatsapp-error' : undefined}
                      value={leadForm.whatsapp}
                      onChange={(e) => {
                        setLeadForm({ ...leadForm, whatsapp: e.target.value });
                        clearFieldError('whatsapp');
                      }}
                      placeholder="(11) 99999-9999"
                      className="b360-form-input"
                    />
                    {fieldErrors.whatsapp && (
                      <p
                        id="lead-whatsapp-error"
                        className="mt-1 text-[11px] font-mono text-red-600 dark:text-red-400"
                      >
                        {fieldErrors.whatsapp}
                      </p>
                    )}
                  </div>

                  <fieldset>
                    <legend
                      id="lead-equipe-legend"
                      className="block text-xs font-mono text-slate-700 dark:text-slate-200 mb-1.5"
                    >
                      Tamanho da equipe comercial
                    </legend>
                    <div
                      className="b360-team-chips"
                      role="radiogroup"
                      aria-labelledby="lead-equipe-legend"
                    >
                      {LANDING_LEAD_EQUIPE_VALUES.map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          role="radio"
                          aria-checked={leadForm.equipe === sz}
                          onClick={() => setLeadForm({ ...leadForm, equipe: sz })}
                          className={`b360-chip-btn ${leadForm.equipe === sz ? 'active' : ''}`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <div className="pt-1">
                    <label
                      htmlFor="lead-consent"
                      className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        id="lead-consent"
                        type="checkbox"
                        checked={leadForm.consent}
                        aria-invalid={Boolean(fieldErrors.consent)}
                        aria-describedby={fieldErrors.consent ? 'lead-consent-error' : undefined}
                        onChange={(e) => {
                          setLeadForm({ ...leadForm, consent: e.target.checked });
                          clearFieldError('consent');
                        }}
                        required
                        className="mt-0.5 rounded border-slate-500 text-[#00D4FF] focus:ring-[#00D4FF]"
                      />
                      <span>
                        {LANDING_DEMO_CONSENT_TEXT}{' '}
                        <Link
                          to="/privacy"
                          className="underline font-semibold text-[#0E7490] dark:text-[#00D4FF] hover:text-[#FF2D9B]"
                        >
                          Política de Privacidade
                        </Link>
                        .
                      </span>
                    </label>
                    {fieldErrors.consent && (
                      <p
                        id="lead-consent-error"
                        className="mt-1 text-[11px] font-mono text-red-600 dark:text-red-400"
                      >
                        {fieldErrors.consent}
                      </p>
                    )}
                  </div>

                  {leadError && (
                    <p
                      role="alert"
                      className="text-[11px] font-mono text-red-600 dark:text-red-400 text-center"
                    >
                      {leadError}
                    </p>
                  )}

                  <div className="pt-2">
                    <button type="submit" disabled={leadLoading} className="b360-submit-cta">
                      {leadLoading ? 'Enviando solicitação...' : 'Solicitar demonstração →'}
                    </button>
                    <p className="mt-2 text-center text-[10px] font-mono text-slate-600 dark:text-slate-300">
                      <Lock className="inline w-3 h-3 mr-1" aria-hidden="true" />
                      Pedido de contato · sem cobrança automática
                    </p>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </motion.section>
    </div>
  );
}
