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
import { useId } from 'react';

import { type HeroVariant, trackHeroCtaPrimaryClick } from '@/lib/analytics/conversionTelemetry';
import {
  LANDING_DEMO_CONSENT_TEXT,
  LANDING_LEAD_EQUIPE_VALUES,
} from '@/shared/contracts/publicLead.constants';
import { LandingHero } from '../../components/hero-n1/index.js';
import { Sigla } from '../../components/Sigla.js';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** MODO 1: PÁGINA PÚBLICA — hero, módulos, prova social, captura de lead e CTA final. */
import {
  ADAPTIVE_INTEGRATIONS,
  ADAPTIVE_PILLARS,
  renderPillarIcon,
} from './landing360.data.js';
import type { UseLanding360LeadFormResult } from './useLanding360LeadForm.js';

interface Landing360PublicPageProps {
  abVariant: HeroVariant;
  isProblemIntersecting?: boolean;
  handleGoToLogin: () => void;
  isProblemIntersecting: boolean;
  handleGoToLogin: React.MouseEventHandler<HTMLAnchorElement>;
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
      { time: '09:10', text: 'Proposta enviada por e-mail sem vínculo com a conversa de WhatsApp.' },
      { time: 'Dia 3', text: 'Decisor faz pergunta técnica; histórico fica espalhado entre abas e planilhas.' },
      { time: 'Dia 7', text: 'Negócio esfria sem alerta — a gestão só descobre no fechamento do mês.' },
    ],
  },
  after: {
    badge: 'Com Birth Hub 360° (cenário ilustrativo)',
    steps: [
      { time: '09:10', text: 'Bitrix24, WhatsApp e telefonia registram o contexto na mesma linha do tempo.' },
      { time: 'Dia 4', text: 'Alerta identifica proposta parada e aponta o motivo sem precisar caçar abas.' },
      { time: 'Ação', text: 'Copiloto sugere o próximo passo priorizado para o vendedor agir no mesmo dia.' },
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

  const disclaimerId = useId();
  return (
    <div id="conteudo-principal" className="b360-shell">
      {/* 1. PROPOSTA + RECORTE INTERATIVO DA DEMONSTRAÇÃO NA PRIMEIRA DOBRA */}
    <div id="main-content" tabIndex={-1} className="b360-shell">
      {/* Hero Section — N1 Neon Editorial Cinematic */}
      <LandingHero
        abVariant={abVariant}
        onPrimaryCtaClick={() => trackHeroCtaPrimaryClick(abVariant, 'Solicitar demonstração')}
        onGoToLogin={handleGoToLogin}
        onOpenRoiSimulator={handleOpenRoiSimulator}
        onOpenCommandSandbox={() => handleSwitchView('command')}
      />

      <div className="b360-hairline-divider" aria-hidden="true" />
      {/* 11 Módulos — Bento Cinematográfico Refinado (8 Pilares + 3 Complementares) */}
      <section id="destaques" className="b360-pillars-stage" aria-describedby={disclaimerId}>
        <div className="b360-stage-lights" aria-hidden="true" />
        <div className="b360-pillars-head">
          <div>
            <div className="b360-eyebrow">ARQUITETURA DE RECEITA</div>
            <h2>
              Onze módulos.
              <br />
              <span className="b360-grad-a">Uma operação conectada.</span>
            </h2>
            <div id={disclaimerId} className="b360-demo-disclaimer-banner">
              Cenário demonstrativo · Indicadores ilustrativos de simulação
            </div>
          </div>
          <p>
            Oito pilares centrais e três módulos complementares trabalham em conjunto em uma esteira
            integrada — do pipeline à governança, do campo ao social selling.
          </p>
        </div>

      {/* 2. DEMONSTRAÇÃO CURTA · COMPARATIVO INTERATIVO + COPILOTO SIMULADO */}
      <motion.section className="b360-section" id="cenario-demonstrativo" {...revealProps}>
        <div className="b360-feature-grid b360-bento-grid">
          {ADAPTIVE_PILLARS.map((pillar) => (
            <button
              key={pillar.num}
              type="button"
              data-pillar={pillar.num}
              className={`b360-feature-card ${pillar.bentoClass} ${pillar.colorClass}`}
              onClick={() => handleOpenModal(pillar.modalTitle, pillar.modalDesc, pillar.num)}
              aria-label={`Inspecionar capacidades: ${pillar.title}`}
            >
              {/* Imagem de Fundo Editorial com Leve Ampliação no Hover */}
              <div
                className="b360-card-bg"
                style={
                  pillar.bg
                    ? { backgroundImage: `url('${pillar.bg}')` }
                    : {
                        background: 'linear-gradient(140deg, var(--a, #00D4FF), var(--b, #3B82F6))',
                      }
                }
                aria-hidden="true"
              />

              {/* Tonalização Cromática Editorial */}
              <div className="b360-card-tint" aria-hidden="true" />

              {/* Gradiente Scrim de Proteção para Legibilidade Editorial */}
              <div className="b360-card-scrim" aria-hidden="true" />

              {/* Glow Suave Oficial com a Cor do Pilar */}
              <div
                className="b360-card-glow"
                style={{ '--card-accent': pillar.accentColor } as React.CSSProperties}
                aria-hidden="true"
              />

              {/* Contorno Magnético Glassmorphism Reativo */}
              <div className="b360-card-magnetic-rim" aria-hidden="true" />

              {/* Conteúdo do Card em Camada Superior */}
              <div className="b360-card-content">
                <div className="b360-card-header">
                  <span className="b360-pillar-badge">{pillar.num}</span>
                  <span className="b360-pillar-tag">{pillar.tag}</span>
                </div>

                {renderPillarVisual(pillar.num)}

                <div className="b360-card-bottom">
                  {['01', '04', '06', '08', '09', '10', '11'].includes(pillar.num) && (
                    <div className="b360-pillar-icon">{renderPillarIcon(pillar.num)}</div>
                  )}
                  <h3>{pillar.title}</h3>
                  <p>{pillar.desc}</p>
                  <div className="b360-card-foot">
                    <span className="b360-card-kpi">
                      <small>{pillar.kpiPrefix}</small>
                      {pillar.kpi}
                    </span>
                    <span className="b360-card-action">
                      <span>Inspecionar capacidades</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Problema / Contexto */}
      <section className="b360-section" id="problema">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">ELIMINAÇÃO DE SILOS</div>
          <h2>Sua equipe precisa de contexto para avançar.</h2>
          <p>
            Ferramentas isoladas fragmentam o histórico e escondem o que realmente trava o pipeline.
          </p>
        </div>

        <div className="b360-problem-grid">
          <article className="b360-problem-card" aria-label="Chega de silos operacionais">
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">SILOS DE INFORMAÇÃO</span>
              <span className="b360-problem-icon" aria-hidden="true">❌</span>
              <span className="b360-problem-icon">❌</span>
            </div>
            <B360DecryptBlock
              text="Chega de silos operacionais"
              active={isProblemIntersecting}
              delayMs={0}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  CRM, telefonia, e-mails e WhatsApp desconectados forçam os vendedores a caçar
                  informações e retrabalhar contatos.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Linha do tempo 360° unificada onde cada negociação preserva todo o histórico de
                  interações e passagens de bastão.
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#00D4FF]" />
              <span>
                <b>Benefício esperado:</b> menos retrabalho e preparação comercial contextualizada.
              </span>
            </div>
          </article>

          <article className="b360-problem-card" aria-label="Decisões no tempo certo">
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">DECISÕES TARDIAS</span>
              <span className="b360-problem-icon" aria-hidden="true">❌</span>
            <div className="b360-card-action" aria-hidden="true">
              <span className="b360-problem-icon">❌</span>
            </div>
            <B360DecryptBlock
              text="Decisões no tempo certo"
              active={isProblemIntersecting}
              delayMs={180}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  Planilhas estáticas e fechamentos mensais revelam estagnações quando já não há
                  tempo hábil para recuperar a meta.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Telemetria operacional com alertas preditivos de gargalos e desvios de velocidade
                  de ciclo em D+0.
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FF2D9B]" />
              <span>
                <b>Benefício esperado:</b> mais visibilidade de gargalos para priorizar ações.
              </span>
            </div>
          </article>

          <article className="b360-problem-card" aria-label="Nenhuma oportunidade no escuro">
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">OPORTUNIDADES NO ESCURO</span>
              <span className="b360-problem-icon" aria-hidden="true">❌</span>
            <div className="b360-card-action" aria-hidden="true">
              <span className="b360-problem-icon">❌</span>
            </div>
            <B360DecryptBlock
              text="Nenhuma oportunidade no escuro"
              active={isProblemIntersecting}
              delayMs={360}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  Falta de rigor no cumprimento de SLAs faz negócios quentes esfriarem sem
                  acompanhamento ou ação definida.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Orquestração automática de follow-ups com regras de <Sigla sigla="SLA" expansao="acordo de nível de serviço" /> configuráveis e
                  Orquestração automática de follow-ups com regras de SLA configuráveis e
                  recomendação da Próxima Melhor Ação (NBA).
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FFC107]" />
              <span>
                <b>Benefício esperado:</b> acompanhamento de próximos passos conforme regras e SLAs.
              </span>
            </div>
            <div className="b360-card-action">
            <div className="b360-card-action" aria-hidden="true">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
        </div>
      </section>

      {/* Arquitetura da Plataforma */}
      <section className="b360-section" id="plataforma">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">SISTEMA OPERACIONAL COMERCIAL</div>
          <h2>Um centro de comando para a sua receita.</h2>
          <p>Dados, diagnóstico e execução integrados na mesma experiência.</p>
        </div>

        <div className="b360-platform-grid">
          <article className="b360-platform-card" aria-labelledby="plataforma-dados-titulo">
            <div className="b360-platform-icon bg-[#00D4FF]/10 text-[#00D4FF] border border-[#00D4FF]/30">
              <Database className="w-6 h-6" />
            </div>
            <h3 id="plataforma-dados-titulo">Dados e conectividade Multi-CRM</h3>
          <article className="b360-platform-card">
            <h3>Dados e conectividade Multi-CRM</h3>
            <p>
              Conexões via APIs abertas e webhooks mantêm os conectores em produção (Bitrix24,
              WhatsApp Official API, VoiceHub e Webhooks/REST) sincronizados sem duplicação;
              HubSpot, Salesforce e Pipedrive seguem em homologação.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] motion-safe:animate-pulse" />
              <span>Persistência RLS Multi-Tenant</span>
            </div>
          </article>

          <article className="b360-platform-card" aria-labelledby="plataforma-diagnostico-titulo">
            <div className="b360-platform-icon bg-[#FF2D9B]/10 text-[#FF2D9B] border border-[#FF2D9B]/30">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 id="plataforma-diagnostico-titulo">Diagnóstico e inteligência</h3>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" />
          <article className="b360-platform-card">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] animate-pulse" />
            <div className="b360-card-action" aria-hidden="true">
            <h3>Diagnóstico e inteligência</h3>
            <p>
              Analise a saúde das contas, identifique riscos de estagnação e receba recomendações
              preditivas fundamentadas no histórico real de negociações para destravar o fechamento.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D9B] motion-safe:animate-pulse" />
              <span>Copiloto Contextual & NBA</span>
            </div>
          </article>

          <article className="b360-platform-card" aria-labelledby="plataforma-execucao-titulo">
            <div className="b360-platform-icon bg-[#FFC107]/10 text-[#FFC107] border border-[#FFC107]/30">
              <Workflow className="w-6 h-6" />
            </div>
            <h3 id="plataforma-execucao-titulo">Execução e orquestração</h3>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" />
          <article className="b360-platform-card">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D9B] animate-pulse" />
            <div className="b360-card-action" aria-hidden="true">
            <h3>Execução e orquestração</h3>
            <p>
              Coordene a rotina de SDRs, Closers e liderança com cadências multicanal, regras
              rígidas de SLA e supervisão autônoma para garantir passagens de bastão sem fricção.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FFC107] motion-safe:animate-pulse" />
              <span>Passagem de Bastão com SLA</span>
            </div>
            <div className="b360-card-action">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FFC107] animate-pulse" />
            <div className="b360-card-action" aria-hidden="true">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
        </div>
      </section>

      {/* Fluxo */}
      <section className="b360-section" id="fluxo">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">JORNADA COMPLETA</div>
          <h2>Da prospecção ao fechamento.</h2>
          <p>Um fluxo contínuo, com contexto preservado em cada passagem de bastão.</p>
        </div>

        <div className="b360-flow-connected">
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">01</div>
            <div className="b360-flow-icon">
              <Building2 className="w-5 h-5 text-[#00D4FF]" />
            </div>
            <h3>Entrada e captura</h3>
            <p>
              Leads e contas chegam por CRMs, campanhas de marketing e prospecção ativa com
              enriquecimento automático.
            </p>
            <div className="b360-flow-kpi">Inbound & Outbound</div>
          </div>

          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>

          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">02</div>
            <div className="b360-flow-icon">
              <Target className="w-5 h-5 text-[#FF2D9B]" />
            </div>
            <h3>Enriquecimento B2B</h3>
            <p>
              Dados de empresas, decisores e <Sigla sigla="CNAE" expansao="Classificação Nacional de Atividades Econômicas" /> apoiam a validação imediata do <Sigla sigla="ICP" expansao="perfil de cliente ideal" /> e priorização
              Dados de empresas, decisores e CNAE apoiam a validação imediata do ICP e priorização
              inteligente de contas.
            </p>
            <div className="b360-flow-kpi">Match ICP & QSA</div>
          </div>

          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>

          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">03</div>
            <div className="b360-flow-icon">
              <GitBranch className="w-5 h-5 text-[#FFC107]" />
            </div>
            <h3>Cadência e SLA</h3>
            <p>
              Distribuição automática e contato ágil entre <Sigla sigla="SDR" expansao="representante de desenvolvimento de vendas" /> e Closer seguindo regras operacionais
              Distribuição automática e contato ágil entre SDR e Closer seguindo regras operacionais
              rígidas de SLA.
            </p>
            <div className="b360-flow-kpi">Toques Multicanal</div>
          </div>

          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>

          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">04</div>
            <div className="b360-flow-icon">
              <Bot className="w-5 h-5 text-[#8B7DFF]" />
            </div>
            <h3>Apoio com IA</h3>
            <p>
              Histórico contextual, matriz de objeções e copiloto orientam as abordagens e reuniões
              de negociação.
            </p>
            <div className="b360-flow-kpi">NBA contextual</div>
          </div>

          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>

          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">05</div>
            <div className="b360-flow-icon">
              <LineChart className="w-5 h-5 text-[#00D4FF]" />
            </div>
            <h3>Fechamento e dados</h3>
            <p>
              O aprendizado dos negócios ganhos e perdidos realimenta os modelos estatísticos de
              previsão de receita.
            </p>
            <div className="b360-flow-kpi">Forecast Ponderado</div>
          </div>
        </div>
      </section>

      {/* Seção IA */}
      <section className="b360-section" id="ia">
        <div className="b360-ai-grid">
          <div>
            <div className="b360-eyebrow">CENÁRIO DEMONSTRATIVO · DADOS SIMULADOS</div>
            <h2 className="b360-section-title-cyan mb-4">
              Veja como o Birth Hub 360° destrava uma negociação parada.
      {/* 11 Módulos — Bento Cinematográfico Refinado (8 Pilares + 3 Complementares) */}
      <section id="destaques" className="b360-pillars-stage" aria-labelledby="destaques-titulo">
        <div className="b360-stage-lights" aria-hidden="true" />
        <div className="b360-pillars-head">
            <div className="b360-eyebrow">ARQUITETURA DE RECEITA</div>
            <h2 id="destaques-titulo">
              Onze módulos.
              <br />
              <span className="b360-grad-a">Uma operação conectada.</span>
            </h2>
            <div className="b360-demo-disclaimer-banner">
              Cenário demonstrativo · Indicadores ilustrativos de simulação
            </div>
          </div>
          <p>
            Oito pilares centrais e três módulos complementares trabalham em conjunto em uma esteira
            integrada — do pipeline à governança, do campo ao social selling.
          </p>
        </div>
        <div className="b360-feature-grid b360-bento-grid">
          {ADAPTIVE_PILLARS.map((pillar) => (
            <button
              key={pillar.num}
              type="button"
              data-pillar={pillar.num}
              className={`b360-feature-card ${pillar.bentoClass} ${pillar.colorClass}`}
              onClick={() => handleOpenModal(pillar.modalTitle, pillar.modalDesc, pillar.num)}
              aria-label={`Inspecionar capacidades: ${pillar.title}`}
            >
              {/* Imagem de Fundo Editorial com Leve Ampliação no Hover */}
              <div
                className="b360-card-bg"
                style={
                  pillar.bg
                    ? { backgroundImage: `url('${pillar.bg}')` }
                    : {
                        background: 'linear-gradient(140deg, var(--a, #00D4FF), var(--b, #3B82F6))',
                      }
                }
                aria-hidden="true"
              />
              {/* Tonalização Cromática Editorial */}
              <div className="b360-card-tint" aria-hidden="true" />
              {/* Gradiente Scrim de Proteção para Legibilidade Editorial */}
              <div className="b360-card-scrim" aria-hidden="true" />
              {/* Glow Suave Oficial com a Cor do Pilar */}
              <div
                className="b360-card-glow"
                style={{ '--card-accent': pillar.accentColor } as React.CSSProperties}
                aria-hidden="true"
              />
              {/* Contorno Magnético Glassmorphism Reativo */}
              <div className="b360-card-magnetic-rim" aria-hidden="true" />
              {/* Conteúdo do Card em Camada Superior */}
              <div className="b360-card-content">
                <div className="b360-card-header">
                  <span className="b360-pillar-badge">{pillar.num}</span>
                  <span className="b360-pillar-tag">{pillar.tag}</span>
                </div>
                {renderPillarVisual(pillar.num)}
                <div className="b360-card-bottom">
                  {['01', '04', '06', '08', '09', '10', '11'].includes(pillar.num) && (
                    <div className="b360-pillar-icon">{renderPillarIcon(pillar.num)}</div>
                  )}
                  <h3>{pillar.title}</h3>
                  <p>{pillar.desc}</p>
                  <div className="b360-card-foot">
                    <span className="b360-card-kpi">
                      <small>{pillar.kpiPrefix}</small>
                      {pillar.kpi}
                    </span>
                    <span className="b360-card-action">
                      <span>Inspecionar capacidades</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
      {/* Problema / Contexto */}
      <section className="b360-section" id="problema" aria-labelledby="problema-titulo">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">ELIMINAÇÃO DE SILOS</div>
          <h2 id="problema-titulo">Sua equipe precisa de contexto para avançar.</h2>
          <p>
            Ferramentas isoladas fragmentam o histórico e escondem o que realmente trava o pipeline.
          </p>
        </div>
        <div className="b360-problem-grid">
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">SILOS DE INFORMAÇÃO</span>
              <span className="b360-problem-icon">❌</span>
            </div>
            <B360DecryptBlock
              text="Chega de silos operacionais"
              active={isProblemIntersecting}
              delayMs={0}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  CRM, telefonia, e-mails e WhatsApp desconectados forçam os vendedores a caçar
                  informações e retrabalhar contatos.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Linha do tempo 360° unificada onde cada negociação preserva todo o histórico de
                  interações e passagens de bastão.
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#00D4FF]" />
              <span>
                <b>Benefício esperado:</b> menos retrabalho e preparação comercial contextualizada.
              </span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">DECISÕES TARDIAS</span>
              <span className="b360-problem-icon">❌</span>
            </div>
            <B360DecryptBlock
              text="Decisões no tempo certo"
              active={isProblemIntersecting}
              delayMs={180}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  Planilhas estáticas e fechamentos mensais revelam estagnações quando já não há
                  tempo hábil para recuperar a meta.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Telemetria operacional com alertas preditivos de gargalos e desvios de velocidade
                  de ciclo em D+0.
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FF2D9B]" />
              <span>
                <b>Benefício esperado:</b> mais visibilidade de gargalos para priorizar ações.
              </span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">OPORTUNIDADES NO ESCURO</span>
              <span className="b360-problem-icon">❌</span>
            </div>
            <B360DecryptBlock
              text="Nenhuma oportunidade no escuro"
              active={isProblemIntersecting}
              delayMs={360}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  Falta de rigor no cumprimento de SLAs faz negócios quentes esfriarem sem
                  acompanhamento ou ação definida.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Orquestração automática de follow-ups com regras de SLA configuráveis e
                  recomendação da Próxima Melhor Ação (NBA).
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FFC107]" />
              <span>
                <b>Benefício esperado:</b> acompanhamento de próximos passos conforme regras e SLAs.
              </span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
        </div>
      </section>
      {/* Arquitetura da Plataforma */}
      <section className="b360-section" id="plataforma" aria-labelledby="plataforma-titulo">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">SISTEMA OPERACIONAL COMERCIAL</div>
          <h2 id="plataforma-titulo">Um centro de comando para a sua receita.</h2>
          <p>Dados, diagnóstico e execução integrados na mesma experiência.</p>
        </div>
        <div className="b360-platform-grid">
          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#00D4FF]/10 text-[#00D4FF] border border-[#00D4FF]/30">
              <Database className="w-6 h-6" />
            </div>
            <h3>Dados e conectividade Multi-CRM</h3>
            <p>
              Conexões via APIs abertas e webhooks mantêm os conectores em produção (Bitrix24,
              WhatsApp Official API, VoiceHub e Webhooks/REST) sincronizados sem duplicação;
              HubSpot, Salesforce e Pipedrive seguem em homologação.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] animate-pulse" />
              <span>Persistência RLS Multi-Tenant</span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#FF2D9B]/10 text-[#FF2D9B] border border-[#FF2D9B]/30">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3>Diagnóstico e inteligência</h3>
            <p>
              Analise a saúde das contas, identifique riscos de estagnação e receba recomendações
              preditivas fundamentadas no histórico real de negociações para destravar o fechamento.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D9B] animate-pulse" />
              <span>Copiloto Contextual & NBA</span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#FFC107]/10 text-[#FFC107] border border-[#FFC107]/30">
              <Workflow className="w-6 h-6" />
            </div>
            <h3>Execução e orquestração</h3>
            <p>
              Coordene a rotina de SDRs, Closers e liderança com cadências multicanal, regras
              rígidas de SLA e supervisão autônoma para garantir passagens de bastão sem fricção.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FFC107] animate-pulse" />
              <span>Passagem de Bastão com SLA</span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </article>
        </div>
      </section>
      {/* Fluxo */}
      <section className="b360-section" id="fluxo" aria-labelledby="fluxo-titulo">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">JORNADA COMPLETA</div>
          <h2 id="fluxo-titulo">Da prospecção ao fechamento.</h2>
          <p>Um fluxo contínuo, com contexto preservado em cada passagem de bastão.</p>
        </div>
        <div className="b360-flow-connected">
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">01</div>
            <div className="b360-flow-icon">
              <Building2 className="w-5 h-5 text-[#00D4FF]" />
            </div>
            <h3>Entrada e captura</h3>
            <p>
              Leads e contas chegam por CRMs, campanhas de marketing e prospecção ativa com
              enriquecimento automático.
            </p>
            <div className="b360-flow-kpi">Inbound & Outbound</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">02</div>
            <div className="b360-flow-icon">
              <Target className="w-5 h-5 text-[#FF2D9B]" />
            </div>
            <h3>Enriquecimento B2B</h3>
            <p>
              Dados de empresas, decisores e CNAE apoiam a validação imediata do ICP e priorização
              inteligente de contas.
            </p>
            <div className="b360-flow-kpi">Match ICP & QSA</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">03</div>
            <div className="b360-flow-icon">
              <GitBranch className="w-5 h-5 text-[#FFC107]" />
            </div>
            <h3>Cadência e SLA</h3>
            <p>
              Distribuição automática e contato ágil entre SDR e Closer seguindo regras operacionais
              rígidas de SLA.
            </p>
            <div className="b360-flow-kpi">Toques Multicanal</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">04</div>
            <div className="b360-flow-icon">
              <Bot className="w-5 h-5 text-[#8B7DFF]" />
            </div>
            <h3>Apoio com IA</h3>
            <p>
              Histórico contextual, matriz de objeções e copiloto orientam as abordagens e reuniões
              de negociação.
            </p>
            <div className="b360-flow-kpi">NBA contextual</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">05</div>
            <div className="b360-flow-icon">
              <LineChart className="w-5 h-5 text-[#00D4FF]" />
            </div>
            <h3>Fechamento e dados</h3>
            <p>
              O aprendizado dos negócios ganhos e perdidos realimenta os modelos estatísticos de
              previsão de receita.
            </p>
            <div className="b360-flow-kpi">Forecast Ponderado</div>
          </div>
        </div>
      </section>
      {/* Seção IA */}
      <section className="b360-section" id="ia" aria-labelledby="ia-titulo">
            <div className="b360-eyebrow">COPILOTO COMERCIAL & SUPERVISOR</div>
            <h2 id="ia-titulo" className="text-3xl font-extrabold landing-title-gradient mb-4">
              Inteligência que compreende seu pipeline.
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
      {/* 11 Módulos — Bento Cinematográfico Refinado (8 Pilares + 3 Complementares) */}
      <section id="destaques" className="b360-pillars-stage" aria-label="Destaques da plataforma">
        <div className="b360-stage-lights" aria-hidden="true" />
        <div className="b360-pillars-head">
            <div className="b360-eyebrow">ARQUITETURA DE RECEITA</div>
            <h2>
              Onze módulos.
              <br />
              <span className="b360-grad-a">Uma operação conectada.</span>
            <div className="b360-demo-disclaimer-banner">
              Cenário demonstrativo · Indicadores ilustrativos de simulação
          </div>
          <p>
            Oito pilares centrais e três módulos complementares trabalham em conjunto em uma esteira
            integrada — do pipeline à governança, do campo ao social selling.
          </p>
        </div>
        <div className="b360-feature-grid b360-bento-grid">
          {ADAPTIVE_PILLARS.map((pillar) => (
            <button
              key={pillar.num}
              type="button"
              data-pillar={pillar.num}
              className={`b360-feature-card ${pillar.bentoClass} ${pillar.colorClass}`}
              onClick={() => handleOpenModal(pillar.modalTitle, pillar.modalDesc, pillar.num)}
              aria-label={`Inspecionar capacidades: ${pillar.title}`}
              {/* Imagem de Fundo Editorial com Leve Ampliação no Hover */}
              <div
                className="b360-card-bg"
                style={
                  pillar.bg
                    ? { backgroundImage: `url('${pillar.bg}')` }
                    : {
                        background: 'linear-gradient(140deg, var(--a, #00D4FF), var(--b, #3B82F6))',
                      }
                }
                aria-hidden="true"
              />
              {/* Tonalização Cromática Editorial */}
              <div className="b360-card-tint" aria-hidden="true" />
              {/* Gradiente Scrim de Proteção para Legibilidade Editorial */}
              <div className="b360-card-scrim" aria-hidden="true" />
              {/* Glow Suave Oficial com a Cor do Pilar */}
              <div
                className="b360-card-glow"
                style={{ '--card-accent': pillar.accentColor } as React.CSSProperties}
                aria-hidden="true"
              />
              {/* Contorno Magnético Glassmorphism Reativo */}
              <div className="b360-card-magnetic-rim" aria-hidden="true" />
              {/* Conteúdo do Card em Camada Superior */}
              <div className="b360-card-content">
                <div className="b360-card-header">
                  <span className="b360-pillar-badge">{pillar.num}</span>
                  <span className="b360-pillar-tag">{pillar.tag}</span>
                </div>
                {renderPillarVisual(pillar.num)}
                <div className="b360-card-bottom">
                  {['01', '04', '06', '08', '09', '10', '11'].includes(pillar.num) && (
                    <div className="b360-pillar-icon">{renderPillarIcon(pillar.num)}</div>
                  )}
                  <h3>{pillar.title}</h3>
                  <p>{pillar.desc}</p>
                  <div className="b360-card-foot">
                    <span className="b360-card-kpi">
                      <small>{pillar.kpiPrefix}</small>
                      {pillar.kpi}
                    </span>
                    <span className="b360-card-action">
                      <span>Inspecionar capacidades</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
      {/* Problema / Contexto */}
      <section className="b360-section" id="problema" aria-label="Problema que resolvemos">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">ELIMINAÇÃO DE SILOS</div>
          <h2>Sua equipe precisa de contexto para avançar.</h2>
          <p>
            Ferramentas isoladas fragmentam o histórico e escondem o que realmente trava o pipeline.
          </p>
        </div>
        <div className="b360-problem-grid">
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">SILOS DE INFORMAÇÃO</span>
              <span className="b360-problem-icon">❌</span>
            <B360DecryptBlock
              text="Chega de silos operacionais"
              active={isProblemIntersecting}
              delayMs={0}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  CRM, e-mails e WhatsApp desconectados forçam os vendedores a caçar
                  informações e retrabalhar contatos.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Linha do tempo 360° unificada onde cada negociação preserva todo o histórico de
                  interações e passagens de bastão.
                </p>
              </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#00D4FF]" aria-hidden="true" />
              <span>
                <b>Benefício esperado:</b> menos retrabalho e preparação comercial contextualizada.
              </span>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </article>
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">DECISÕES TARDIAS</span>
              <span className="b360-problem-icon">❌</span>
            <B360DecryptBlock
              text="Decisões no tempo certo"
              active={isProblemIntersecting}
              delayMs={180}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  Planilhas estáticas e fechamentos mensais revelam estagnações quando já não há
                  tempo hábil para recuperar a meta.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Telemetria operacional com alertas de gargalos e desvios de velocidade
                  de ciclo em D+0.
                </p>
              </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FF2D9B]" aria-hidden="true" />
              <span>
                <b>Benefício esperado:</b> mais visibilidade de gargalos para priorizar ações.
              </span>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </article>
          <article className="b360-problem-card">
            <div className="b360-problem-header">
              <span className="b360-problem-tag">OPORTUNIDADES NO ESCURO</span>
              <span className="b360-problem-icon">❌</span>
            <B360DecryptBlock
              text="Nenhuma oportunidade no escuro"
              active={isProblemIntersecting}
              delayMs={360}
            />
            <div className="b360-problem-body">
              <div className="b360-problem-row">
                <span className="b360-label-flag red">Problema</span>
                <p>
                  Falta de acompanhamento faz negócios quentes esfriarem sem
                  acompanhamento ou ação definida.
                </p>
              </div>
              <div className="b360-problem-row">
                <span className="b360-label-flag cyan">Solução Birth Hub</span>
                <p>
                  Cadências de follow-up com fila priorizada e recomendação da Próxima Melhor
                  Ação (NBA).
                </p>
              </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FFC107]" aria-hidden="true" />
              <span>
                <b>Benefício esperado:</b> acompanhamento de próximos passos com fila priorizada.
              </span>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </article>
        </div>
      </section>
      {/* Arquitetura da Plataforma */}
      <section className="b360-section" id="plataforma" aria-label="A plataforma">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">SISTEMA OPERACIONAL COMERCIAL</div>
          <h2>Um centro de comando para a sua receita.</h2>
          <p>Dados, diagnóstico e execução integrados na mesma experiência.</p>
        </div>
        <div className="b360-platform-grid">
          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#00D4FF]/10 text-[#00D4FF] border border-[#00D4FF]/30">
              <Database className="w-6 h-6" aria-hidden="true" />
            <h3>Dados e conectores</h3>
            <p>
              Conexões via APIs e webhooks mantêm os conectores disponíveis hoje (Bitrix24,
              WhatsApp Official API e Webhooks/REST) sincronizados com deduplicação.
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] animate-pulse" />
              <span>Persistência RLS Multi-Tenant</span>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </article>
          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#FF2D9B]/10 text-[#FF2D9B] border border-[#FF2D9B]/30">
              <Sparkles className="w-6 h-6" aria-hidden="true" />
            <h3>Diagnóstico e inteligência</h3>
            <p>
              Acompanhe contas e negociações e receba recomendações no contexto registrado para destravar o fechamento.
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D9B] animate-pulse" />
              <span>Copiloto Contextual & NBA</span>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </article>
          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#FFC107]/10 text-[#FFC107] border border-[#FFC107]/30">
              <Workflow className="w-6 h-6" aria-hidden="true" />
            <h3>Execução e orquestração</h3>
            <p>
              Coordene a rotina de SDRs, Closers e liderança com cadências multicanal e
              passagens de bastão registradas.
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FFC107] animate-pulse" />
              <span>Passagem de bastão registrada</span>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </article>
        </div>
      </section>
      {/* Fluxo */}
      <section className="b360-section" id="fluxo" aria-label="Fluxo de trabalho">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">JORNADA COMPLETA</div>
          <h2>Da prospecção ao fechamento.</h2>
          <p>Um fluxo contínuo, com contexto preservado em cada passagem de bastão.</p>
        </div>
        <div className="b360-flow-connected">
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">01</div>
            <div className="b360-flow-icon">
              <Building2 className="w-5 h-5 text-[#00D4FF]" aria-hidden="true" />
            <h3>Entrada e captura</h3>
            <p>
              Leads e contas chegam por CRMs, campanhas de marketing e prospecção ativa com
              enriquecimento automático.
            <div className="b360-flow-kpi">Inbound & Outbound</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" aria-hidden="true" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">02</div>
            <div className="b360-flow-icon">
              <Target className="w-5 h-5 text-[#FF2D9B]" aria-hidden="true" />
            <h3>Enriquecimento B2B</h3>
            <p>
              Dados cadastrais da empresa apoiam a priorização
              inteligente de contas.
            <div className="b360-flow-kpi">Match ICP & QSA</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" aria-hidden="true" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">03</div>
            <div className="b360-flow-icon">
              <GitBranch className="w-5 h-5 text-[#FFC107]" aria-hidden="true" />
            <h3>Cadência e próxima ação</h3>
            <p>
              Distribuição e contato entre SDR e Closer com fila priorizada e próxima ação
              definida.
            <div className="b360-flow-kpi">Toques Multicanal</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" aria-hidden="true" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">04</div>
            <div className="b360-flow-icon">
              <Bot className="w-5 h-5 text-[#8B7DFF]" aria-hidden="true" />
            <h3>Apoio com IA</h3>
            <p>
              Histórico contextual, matriz de objeções e copiloto orientam as abordagens e reuniões
              de negociação.
            <div className="b360-flow-kpi">NBA contextual</div>
          </div>
          <div className="b360-flow-connector" aria-hidden="true">
            <div className="b360-flow-line" />
            <ArrowRight className="w-4 h-4 b360-flow-arrow" aria-hidden="true" />
          </div>
          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">05</div>
            <div className="b360-flow-icon">
              <LineChart className="w-5 h-5 text-[#00D4FF]" aria-hidden="true" />
            <h3>Fechamento e dados</h3>
            <p>
              O aprendizado dos negócios ganhos e perdidos realimenta os modelos estatísticos de
              previsão de receita.
            <div className="b360-flow-kpi">Forecast Ponderado</div>
          </div>
        </div>
      </section>
      {/* Seção IA */}
      <section className="b360-section" id="ia" aria-label="Copiloto comercial">
            <div className="b360-eyebrow">COPILOTO COMERCIAL</div>
            <h2 className="text-3xl font-extrabold landing-title-gradient mb-4">
              Inteligência que compreende seu pipeline.
            <p className="text-slate-400 text-base mb-6">
              O copiloto analisa o estágio de cada negociação, o histórico das interações e as
              objeções recorrentes para apoiar sua equipe durante a negociação.
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-6">
              <div className="p-4 rounded-2xl border border-cyan-500/20 bg-slate-900 b360-dark-card dark:bg-[#0B1A2E]/80">
                <div className="flex items-center gap-2 mb-1.5">
                  <Sparkles className="w-4 h-4 text-[#00D4FF]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#00D4FF]">Diagnóstico de entraves</h3>
                </div>
                <p className="text-slate-300 dark:text-slate-400 text-xs leading-relaxed">
                  Identifique negócios estagnados no funil e receba o contexto exato do motivo de
                  bloqueio.
                </p>
              </div>
              <div className="p-4 rounded-2xl border border-pink-500/20 bg-slate-900 b360-dark-card dark:bg-[#0B1A2E]/80">
                <div className="flex items-center gap-2 mb-1.5">
                  <Target className="w-4 h-4 text-[#FF2D9B]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#FF2D9B]">Próxima melhor ação (NBA)</h3>
                </div>
                <p className="text-slate-300 dark:text-slate-400 text-xs leading-relaxed">
                  Receba recomendações no contexto registrado para avançar negociações e contornar
                  objeções.
                </p>
              </div>
              <div className="p-4 rounded-2xl border border-amber-500/20 bg-slate-900 b360-dark-card dark:bg-[#0B1A2E]/80">
                <div className="flex items-center gap-2 mb-1.5">
                  <Clock className="w-4 h-4 text-[#FFC107]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#FFC107]">Contexto histórico</h3>
                </div>
                <p className="text-slate-300 dark:text-slate-400 text-xs leading-relaxed">
                  Histórico de interações, e-mails trocados e propostas enviadas no contexto da conta.
                </p>
              </div>
              <div className="p-4 rounded-2xl border border-indigo-500/20 bg-slate-900 b360-dark-card dark:bg-[#0B1A2E]/80">
                <div className="flex items-center gap-2 mb-1.5">
                  <Bot className="w-4 h-4 text-[#8B7DFF]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#8B7DFF]">Aprovação humana</h3>
                </div>
                <p className="text-slate-300 dark:text-slate-400 text-xs leading-relaxed">
                  Ações de alto impacto passam por aprovação humana antes de executar.
                </p>
              </div>
            </div>
          </div>

          <div className="b360-copilot-card b360-spotlight-surface" onMouseMove={handleSpotlightMove}>
            <div className="b360-copilot-top">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#00D4FF]" aria-hidden="true" />
                <span>DIRETRIZ COMERCIAL</span>
                <span className="w-2 h-2 rounded-full bg-[#00D4FF] motion-safe:animate-pulse" />
                <span>COPILOTO ON-LINE</span>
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
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#00D4FF] mb-1">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Próxima Ação Sugerida (NBA):</span>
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
                <span>Aplicar recomendação na oportunidade</span>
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
      {/* Ecossistema / Integrações */}
      <section className="b360-section" id="ecossistema" aria-label="Ecossistema">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">TRÊS GANHOS COMERCIAIS</div>
          <h2>Menos tempo caçando contexto, mais foco no que fecha.</h2>
      {/* Ecossistema / Integrações */}
      <section className="b360-section" id="ecossistema" aria-labelledby="ecossistema-titulo">
          <div className="b360-eyebrow">CONECTIVIDADE TOTAL</div>
          <h2 id="ecossistema-titulo">Conectado ao seu ecossistema.</h2>
          <p>
            O Birth Hub 360° reúne histórico, alertas e prioridades no fluxo diário de vendas.
          </p>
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
                  <img src={integ.icon} alt="" />
                  <img src={integ.icon} alt={`${integ.name} logo`} width={44} height={44} loading="lazy" decoding="async" />
                  <img src={integ.icon} alt="" aria-hidden="true" />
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
        <div className="b360-integrations" role="list" aria-label="Integrações disponíveis">
          {ADAPTIVE_INTEGRATIONS.map((integ) => (
            <article key={integ.name} className="b360-integration-card" role="listitem" aria-label={integ.name}>
                  <img src={integ.icon} alt={`Logotipo ${integ.name}`} loading="lazy" decoding="async" />
                {integ.statusLabel ? (
                  <span className={`b360-status-pill ${integ.status}`}>
                    {integ.status === 'active' && <span className="b360-status-dot green" />}
                    {integ.status === 'in_dev' && <span className="b360-status-dot amber" />}
                    {integ.status === 'planned' && <span className="b360-status-dot slate" />}
                    <span>{integ.statusLabel}</span>
                ) : null}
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
      {/* ================================================================= */}
      {/* SEÇÃO 5: PROVAS SOCIAIS, CASOS DE SUCESSO & SELOS DE SEGURANÇA   */}
      {/* ================================================================= */}
      <section className="b360-section b360-proof-stage" id="provas-sociais" aria-labelledby="provas-sociais-titulo">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">CONFIANÇA E SEGURANÇA</div>
          <h2 id="provas-sociais-titulo">Garantias reais de plataforma, não promessas de marketing.</h2>
      <section className="b360-section b360-proof-stage" id="provas-sociais">
          <h2>Controles de plataforma descritos sem promessa de marketing.</h2>
          <p>
            Isolamento multi-tenant, criptografia de dados e conformidade LGPD fazem parte da
            arquitetura do Birth Hub 360°.
          </p>
        </div>

        {/* Selos de Segurança e Certificações */}
        <div className="b360-trust-seals" aria-label="Garantias de segurança e conformidade">
          <div className="b360-seal-item">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <span>Criptografia AES-256 Ponta a Ponta</span>
        <div className="b360-trust-seals" role="group" aria-label="Controles de segurança e conformidade">
            <span>Criptografia AES-256-GCM em repouso para credenciais e PII</span>
          </div>
          <div className="b360-security-card">
            <span className="b360-security-icon text-[#6D28D9] dark:text-[#8B7DFF]">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <strong>Isolamento multi-tenant no banco</strong>
              <p>Separação de dados por organização diretamente via PostgreSQL RLS.</p>
            </div>
      {/* ================================================================= */}
      {/* SEÇÃO 5: PROVAS SOCIAIS, CASOS DE SUCESSO & SELOS DE SEGURANÇA   */}
      {/* ================================================================= */}
      <section className="b360-section b360-proof-stage" id="provas-sociais">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">CONFIANÇA E SEGURANÇA</div>
          <h2>Garantias reais de plataforma, não promessas de marketing.</h2>
          <p>
            Isolamento multi-tenant, criptografia de dados e conformidade <Sigla sigla="LGPD" expansao="Lei Geral de Proteção de Dados" /> fazem parte da
            arquitetura do Birth Hub 360°.
          </p>
        </div>

        {/* Selos de Segurança e Certificações */}
        <div className="b360-trust-seals" aria-label="Garantias de segurança e conformidade">
          <div className="b360-seal-item">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <span>Criptografia AES-256 Ponta a Ponta</span>
          <div className="b360-seal-item">
            <Lock className="w-5 h-5 text-cyan-400" />
            <span>Isolamento Multi-Tenant via Postgres <Sigla sigla="RLS" expansao="segurança em nível de linha" /></span>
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
      {/* ================================================================= */}
      {/* SEÇÃO 5: PROVAS SOCIAIS, CASOS DE SUCESSO & SELOS DE SEGURANÇA   */}
      {/* ================================================================= */}
      <section className="b360-section b360-proof-stage" id="provas-sociais" aria-label="Provas sociais">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">CONFIANÇA E SEGURANÇA</div>
          <h2>Segurança e governança da plataforma.</h2>
          <p>
            Isolamento por organização, controle de acesso por papel e gestão de
            consentimento fazem parte da arquitetura do Birth Hub 360°.
          </p>
        </div>

        {/* Selos de Segurança e Certificações */}
        <div className="b360-trust-seals" aria-label="Recursos de segurança e conformidade">
          <div className="b360-seal-item">
            <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            <span>Controle de acesso por papel</span>
          <div className="b360-seal-item">
            <Lock className="w-5 h-5 text-cyan-400" aria-hidden="true" />
            <span>Isolamento por organização</span>
          <div className="b360-seal-item">
            <CheckCircle2 className="w-5 h-5 text-purple-400" aria-hidden="true" />
            <span>Consentimento e opt-out registrados</span>
          <div className="b360-seal-item">
            <Award className="w-5 h-5 text-amber-400" aria-hidden="true" />
            <span>Trilha de auditoria de ações</span>
            <Award className="w-5 h-5 text-amber-400" />
            <span>Governança, auditoria e rastreabilidade de acessos</span>
          </div>
        </div>
      </motion.section>

      <div className="b360-hairline-divider" aria-hidden="true" />

      {/* 5. FORMULÁRIO UNIFICADO: SOLICITAR DEMONSTRAÇÃO */}
      <motion.section className="b360-lead-capture-wrapper" id="demonstracao" {...revealProps}>
      {/* ================================================================= */}
      {/* SEÇÃO 4: FORMULÁRIO OBJETIVO DE CONVERSÃO (DEMONSTRAÇÃO PRÁTICA)  */}
      {/* ================================================================= */}
      <section className="b360-lead-capture-wrapper" id="demonstracao" aria-label="Solicitar demonstração">
      <section className="b360-lead-capture-wrapper" id="demonstracao" aria-labelledby="demonstracao-titulo">
        <div className="b360-lead-card">
          <div className="b360-lead-grid">
            <div>
              <div className="b360-eyebrow">PEDIDO DE CONTATO</div>
              <h2 className="b360-lead-title mb-3">Solicitar demonstração</h2>
              <p className="b360-lead-subtitle mb-6">
                Este formulário registra um <strong>pedido de contato</strong> — não é uma reserva
                automática em agenda. Nossa equipe retorna pelos dados informados para combinar o
                melhor horário.
              <div className="b360-eyebrow">SESSÃO PRÁTICA EXCLUSIVA</div>
              <h2 className="text-2xl sm:text-3xl font-extrabold mb-3">
              <h2 id="demonstracao-titulo" className="text-2xl sm:text-3xl font-extrabold mb-3">
                Veja sua operação comercial operando em 360°.
              </h2>
              <p className="text-sm text-slate-300 dark:text-slate-400 leading-relaxed mb-6">
                Em 25 minutos, nosso arquiteto de receita mostrará como identificar gargalos no seu
                funil e como o copiloto de IA apoia a equipe com aprovação humana.
                funil, recuperar propostas e implantar copilotos de IA com total controle.
              </p>

              {typeof window !== 'undefined' &&
                (window.location.hostname === 'localhost' ||
                  window.location.hostname === '127.0.0.1') && (
                  <p
                    role="note"
                    className="mb-5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-mono text-[#92400E] dark:text-[#FCD34D]"
                  >
                    Ambiente de prévia local: o envio só é confirmado se o servidor de e-mail
                    (SMTP) estiver configurado. Nenhum contato real é disparado em modo de prévia.
                  </p>
                )}

              <div className="space-y-3.5 mb-6">
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 text-[#0E7490] dark:text-[#00D4FF] text-xs font-bold"
                    aria-hidden="true"
                  >
                    ✓
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 text-[#00D4FF] text-xs font-bold">
                    <span aria-hidden="true">✓</span>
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
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pink-500/20 text-[#FF2D9B] text-xs font-bold">
                    <span aria-hidden="true">✓</span>
                  </span>
                  <div>
                    <strong className="text-xs font-bold text-[#A21CAF] dark:text-[#F472B6] block">
                      Coleta mínima de dados
                    </strong>
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      Apenas os dados essenciais para retornar seu contato, conforme nossa Política
                      de Privacidade.
                    <span className="text-xs text-slate-400">
                      Estimativa ilustrativa de receita recuperável em um horizonte de 90 dias.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">
                    <span aria-hidden="true">✓</span>
                  </span>
                  <div>
                    <strong className="text-xs font-bold text-slate-200 block">
                      Retorno por canal informado
                    </strong>
                    <span className="text-xs text-slate-400">
                      Nossa equipe contata você para alinhar o melhor horário da agenda.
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
              <div className="p-3.5 rounded-xl border border-cyan-500/20 bg-cyan-950/20 text-xs text-cyan-200 flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0 text-[#00D4FF]" aria-hidden="true" />
                <span>Sessão assistida por um especialista de operações comerciais.</span>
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
                <div role="status" className="text-center py-8 space-y-4 rounded-2xl bg-slate-900/80 dark:bg-[#071322]/90 p-6 border border-emerald-500/30">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                <div role="status" aria-live="polite" className="text-center py-8 space-y-4 rounded-2xl bg-slate-900/80 dark:bg-[#071322]/90 p-6 border border-emerald-500/30">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" />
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
                      className="text-xs font-mono text-slate-400 hover:text-slate-200 underline"
                    >
                      Enviar outra solicitação
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleLeadSubmit} noValidate className="space-y-3.5">
                <form onSubmit={handleLeadSubmit} className="space-y-3.5" aria-label="Formulário de solicitação de demonstração">
                  {/* Honeypot anti-spam: invisível para humanos, bots preenchem. */}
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
                      name="nome"
                      autoComplete="name"
                      type="text"
                      autoComplete="name"
                      enterKeyHint="next"
                      required
                      autoComplete="name"
                      aria-invalid={Boolean(fieldErrors.nome)}
                      aria-describedby={fieldErrors.nome ? 'lead-nome-error' : undefined}
                      aria-required="true"
                      minLength={2}
                      maxLength={120}
                      aria-invalid={leadError ? true : undefined}
                      aria-describedby={leadError ? 'lead-form-error' : undefined}
                      value={leadForm.nome}
                      onChange={(e) => {
                        setLeadForm({ ...leadForm, nome: e.target.value });
                        clearFieldError('nome');
                      }}
                      placeholder="Ex: Mariana Albuquerque"
                      autoComplete="name"
                      aria-invalid={Boolean(leadError)}
                      aria-describedby={leadError ? 'lead-form-error' : undefined}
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
                      name="email"
                      autoComplete="email"
                      type="email"
                      autoComplete="email"
                      spellCheck={false}
                      autoCapitalize="none"
                      enterKeyHint="next"
                      required
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'lead-email-error' : undefined}
                      aria-required="true"
                      maxLength={254}
                      aria-invalid={leadError ? true : undefined}
                      aria-describedby={leadError ? 'lead-form-error' : undefined}
                      value={leadForm.email}
                      onChange={(e) => {
                        setLeadForm({ ...leadForm, email: e.target.value });
                        clearFieldError('email');
                      }}
                      placeholder="voce@suaempresa.com.br"
                      autoComplete="email"
                      aria-invalid={Boolean(leadError)}
                      aria-describedby={leadError ? 'lead-form-error' : undefined}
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
                      name="whatsapp"
                      autoComplete="tel"
                      type="tel"
                      autoComplete="tel"
                      aria-invalid={Boolean(fieldErrors.whatsapp)}
                      aria-describedby={fieldErrors.whatsapp ? 'lead-whatsapp-error' : undefined}
                      inputMode="tel"
                      enterKeyHint="done"
                      pattern="[0-9()\-\s]{10,20}"
                      title="Informe DDD e número, ex.: (11) 99999-9999"
                      maxLength={20}
                      aria-invalid={leadError ? true : undefined}
                      aria-describedby={leadError ? 'lead-form-error' : undefined}
                      value={leadForm.whatsapp}
                      onChange={(e) => {
                        setLeadForm({ ...leadForm, whatsapp: e.target.value });
                        clearFieldError('whatsapp');
                      }}
                      placeholder="(11) 99999-9999"
                      autoComplete="tel"
                      inputMode="tel"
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
                  <div>
                    <span id="lead-equipe-label" className="block text-xs font-mono text-slate-300 mb-1.5">
                      Tamanho da Equipe Comercial
                    </span>
                    <div className="b360-team-chips" role="group" aria-labelledby="lead-equipe-label">
                      {['1 a 5', '6 a 15', '16 a 50', '50+'].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          role="radio"
                          aria-checked={leadForm.equipe === sz}
                  <fieldset className="m-0 border-0 p-0">
                  <fieldset className="border-0 p-0 m-0 min-w-0">
                    <legend className="block text-xs font-mono text-slate-300 mb-1.5">
                      Tamanho da Equipe Comercial
                    <div className="b360-team-chips">
                      {['1 a 5', '6 a 15', '16 a 50', '50+'].map((sz) => (
                          aria-pressed={leadForm.equipe === sz}
                          onClick={() => setLeadForm({ ...leadForm, equipe: sz })}
                          aria-pressed={leadForm.equipe === sz}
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
                    <label className="flex items-start gap-2 text-xs text-slate-400 cursor-pointer">
                      <input
                        id="lead-consent"
                        type="checkbox"
                        aria-invalid={leadError ? true : undefined}
                        aria-describedby={leadError ? 'lead-form-error' : undefined}
                        checked={leadForm.consent}
                        aria-invalid={Boolean(fieldErrors.consent)}
                        aria-describedby={fieldErrors.consent ? 'lead-consent-error' : undefined}
                        onChange={(e) => {
                          setLeadForm({ ...leadForm, consent: e.target.checked });
                          clearFieldError('consent');
                        }}
                        aria-invalid={Boolean(leadError)}
                        aria-describedby={leadError ? 'lead-form-error' : undefined}
                        onChange={(e) => setLeadForm({ ...leadForm, consent: e.target.checked })}
                        required
                        className="mt-0.5 rounded border-slate-500 text-[#00D4FF] focus:ring-[#00D4FF]"
                        name="consent"
                        onChange={(e) => setLeadForm({ ...leadForm, consent: e.target.checked })}
                        aria-required="true"
                        className="mt-0.5 rounded border-slate-700 text-[#00D4FF] focus:ring-[#00D4FF]"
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
                      <span>{LANDING_DEMO_CONSENT_TEXT} <span aria-hidden="true">*</span></span>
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
                      id="lead-form-error"
                      className="text-[11px] font-mono text-red-400 text-center"
                    >
                    <p role="alert" className="text-xs font-mono text-red-400 text-center">
                    <p id="lead-form-error" role="alert" className="text-[11px] font-mono text-red-400 text-center">
                      {leadError}
                    </p>
                  )}

                  <div className="pt-2">
                    <button type="submit" disabled={leadLoading} className="b360-submit-cta">
                      {leadLoading ? 'Enviando solicitação...' : 'Solicitar demonstração →'}
                    <button type="submit" disabled={leadLoading} aria-busy={leadLoading} className="b360-submit-cta">
                      {leadLoading
                        ? 'Enviando Solicitação...'
                        : <>SOLICITAR DEMONSTRAÇÃO GRATUITA <span aria-hidden="true">→</span></>}
                    </button>
                    <p className="mt-2 text-center text-[10px] font-mono text-slate-600 dark:text-slate-300">
                    <button type="submit" disabled={leadLoading} aria-busy={leadLoading} className="b360-submit-cta">
                      {leadLoading
                        ? 'Enviando Solicitação...'
                        : 'SOLICITAR DEMONSTRAÇÃO GRATUITA →'}
                    <p className="mt-2 text-center text-xs font-mono text-slate-400">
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
      </section>

      {/* Final CTA */}
      <section className="b360-final-cta" aria-label="Chamada final">
        <div className="b360-eyebrow">OPERAÇÃO COMERCIAL CONECTADA</div>
        <h2>Coloque sua operação comercial sob comando.</h2>
        <p>
          Explore a experiência do Birth Hub 360° e descubra como dados, equipe e execução se
          trabalham juntos em uma única plataforma.
      <section className="b360-final-cta">
        <div className="b360-eyebrow">CONTROLE TOTAL DE RECEITA</div>
          potencializam mutuamente em uma única plataforma soberana.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-4">
          <a
            href="#demonstracao"
            className="b360-aurora"
            onClick={() =>
              trackHeroCtaPrimaryClick(abVariant, 'Solicitar Demonstração - Final')
            }
          >
            <span className="b360-aurora-inner">
              Solicitar demonstração <span aria-hidden="true">→</span>
              trackHeroCtaPrimaryClick(abVariant, 'Garantir Demonstração Gratuita - Final')
              Garantir Demonstração Gratuita <span aria-hidden="true">→</span>
            </span>
          </a>
          <button type="button" onClick={handleOpenRoiSimulator} className="b360-hero-pill-btn">
            Simular ROI Comercial ↗
            Simular ROI Comercial <span aria-hidden="true">↗</span>
          </button>
          <button
            className="b360-hero-secondary-btn"
            type="button"
            onClick={() => handleSwitchView('command')}
          >
            Ver Command Center
          </button>
          <button type="button" onClick={handleGoToLogin} className="b360-hero-secondary-btn">
            Acessar Plataforma
          <Link to="/login" onClick={handleGoToLogin} className="b360-hero-secondary-btn">
          </Link>
          </button>
        </div>
      </section>
    </div>
  );
}
