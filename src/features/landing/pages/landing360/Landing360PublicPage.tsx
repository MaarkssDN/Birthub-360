import {
  ArrowRight,
  Award,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  GitBranch,
  LineChart,
  Lock,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import type React from 'react';

import { type HeroVariant, trackHeroCtaPrimaryClick } from '@/lib/analytics/conversionTelemetry';

import { LANDING_DEMO_CONSENT_TEXT } from '@/shared/contracts/publicLead.constants';
import { B360DecryptBlock, B360UnifiedPipelineFlow } from '../../components/CinematicFX.js';
import { LandingHero } from '../../components/hero-n1/index.js';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** MODO 1: PÁGINA PÚBLICA — hero, módulos, prova social, captura de lead e CTA final. */
import {
  ADAPTIVE_INTEGRATIONS,
  ADAPTIVE_PILLARS,
  renderPillarIcon,
  renderPillarVisual,
} from './landing360.data.js';
import type { UseLanding360LeadFormResult } from './useLanding360LeadForm.js';
interface Landing360PublicPageProps {
  abVariant: HeroVariant;
  isProblemIntersecting: boolean;
  handleGoToLogin: () => void;
  handleOpenRoiSimulator: () => void;
  handleSwitchView: (mode: 'public' | 'command') => void;
  handleOpenModal: (title: string, desc: string, pillarNum?: string) => void;
  lead: UseLanding360LeadFormResult;
}

export function Landing360PublicPage({
  abVariant,
  isProblemIntersecting,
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
    handleLeadSubmit,
  },
}: Landing360PublicPageProps) {
  return (
    <div className="b360-shell">
      {/* Hero Section — N1 Neon Editorial Cinematic */}
      <LandingHero
        abVariant={abVariant}
        onPrimaryCtaClick={() => trackHeroCtaPrimaryClick(abVariant, 'Agendar demonstração')}
        onGoToLogin={handleGoToLogin}
        onOpenRoiSimulator={handleOpenRoiSimulator}
        onOpenCommandSandbox={() => handleSwitchView('command')}
      />

      {/* 11 Módulos — Bento Cinematográfico Refinado (8 Pilares + 3 Complementares) */}
      <section id="destaques" className="b360-pillars-stage" aria-label="Destaques da plataforma">
        <div className="b360-stage-lights" aria-hidden="true" />
        <div className="b360-pillars-head">
          <div>
            <div className="b360-eyebrow">ARQUITETURA DE RECEITA</div>
            <h2>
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
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#00D4FF]" aria-hidden="true" />
              <span>
                <b>Benefício esperado:</b> menos retrabalho e preparação comercial contextualizada.
              </span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                  Telemetria operacional com alertas de gargalos e desvios de velocidade
                  de ciclo em D+0.
                </p>
              </div>
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FF2D9B]" aria-hidden="true" />
              <span>
                <b>Benefício esperado:</b> mais visibilidade de gargalos para priorizar ações.
              </span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
            </div>
            <div className="b360-problem-kpi">
              <TrendingUp className="w-4 h-4 text-[#FFC107]" aria-hidden="true" />
              <span>
                <b>Benefício esperado:</b> acompanhamento de próximos passos com fila priorizada.
              </span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar impacto</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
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
            </div>
            <h3>Dados e conectores</h3>
            <p>
              Conexões via APIs e webhooks mantêm os conectores disponíveis hoje (Bitrix24,
              WhatsApp Official API e Webhooks/REST) sincronizados com deduplicação.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] animate-pulse" />
              <span>Persistência RLS Multi-Tenant</span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </article>

          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#FF2D9B]/10 text-[#FF2D9B] border border-[#FF2D9B]/30">
              <Sparkles className="w-6 h-6" aria-hidden="true" />
            </div>
            <h3>Diagnóstico e inteligência</h3>
            <p>
              Acompanhe contas e negociações e receba recomendações no contexto registrado para destravar o fechamento.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF2D9B] animate-pulse" />
              <span>Copiloto Contextual & NBA</span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </article>

          <article className="b360-platform-card">
            <div className="b360-platform-icon bg-[#FFC107]/10 text-[#FFC107] border border-[#FFC107]/30">
              <Workflow className="w-6 h-6" aria-hidden="true" />
            </div>
            <h3>Execução e orquestração</h3>
            <p>
              Coordene a rotina de SDRs, Closers e liderança com cadências multicanal e
              passagens de bastão registradas.
            </p>
            <div className="b360-platform-badge">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FFC107] animate-pulse" />
              <span>Passagem de bastão registrada</span>
            </div>
            <div className="b360-card-action">
              <span>Inspecionar capacidades</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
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
            <ArrowRight className="w-4 h-4 b360-flow-arrow" aria-hidden="true" />
          </div>

          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">02</div>
            <div className="b360-flow-icon">
              <Target className="w-5 h-5 text-[#FF2D9B]" aria-hidden="true" />
            </div>
            <h3>Enriquecimento B2B</h3>
            <p>
              Dados cadastrais da empresa apoiam a priorização
              inteligente de contas.
            </p>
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
            </div>
            <h3>Cadência e próxima ação</h3>
            <p>
              Distribuição e contato entre SDR e Closer com fila priorizada e próxima ação
              definida.
            </p>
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
            <ArrowRight className="w-4 h-4 b360-flow-arrow" aria-hidden="true" />
          </div>

          <div className="b360-flow-card">
            <div className="b360-flow-num-badge">05</div>
            <div className="b360-flow-icon">
              <LineChart className="w-5 h-5 text-[#00D4FF]" aria-hidden="true" />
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
      <section className="b360-section" id="ia" aria-label="Copiloto comercial">
        <div className="b360-ai-grid">
          <div>
            <div className="b360-eyebrow">COPILOTO COMERCIAL</div>
            <h2 className="text-3xl font-extrabold landing-title-gradient mb-4">
              Inteligência que compreende seu pipeline.
            </h2>
            <p className="text-slate-400 text-base mb-6">
              O copiloto analisa o estágio de cada negociação, o histórico das interações e as
              objeções recorrentes para apoiar sua equipe durante a negociação.
            </p>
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

          <div className="b360-copilot-card">
            <div className="b360-copilot-top">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#00D4FF] animate-pulse" />
                <span>COPILOTO ON-LINE</span>
              </div>
              <small>Simulação Contextual</small>
            </div>
            <div className="b360-copilot-deal-info">
              <span className="b360-copilot-deal-tag">OPORTUNIDADE #1042</span>
              <h3>Oportunidade pede atenção.</h3>
              <p className="b360-copilot-deal-desc">
                Proposta comercial no valor de <strong>R$ 145.000</strong> enviada há 4 dias sem
                retorno registrado após reunião técnica.
              </p>
            </div>
            <div className="b360-suggestion-box">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#00D4FF] mb-1">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Próxima Ação Sugerida (NBA):</span>
              </div>
              <p>
                Retomar contato com o CFO destacando o caso de ROI simulado (payback estimado em 45
                dias) e propor reunião executiva de implantação com modelo parcelado.
              </p>
            </div>
            <div className="b360-copilot-actions">
              <button
                type="button"
                onClick={() =>
                  handleOpenModal(
                    'Copiloto de IA',
                    'Simulação do Copiloto de IA em negociação real.',
                  )
                }
                className="b360-copilot-apply-btn"
              >
                <span>Aplicar recomendação na oportunidade</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Ecossistema / Integrações */}
      <section className="b360-section" id="ecossistema" aria-label="Ecossistema">
        <div className="b360-sectionhead">
          <div className="b360-eyebrow">CONECTIVIDADE TOTAL</div>
          <h2>Conectado ao seu ecossistema.</h2>
          <p>
            Uma operação aberta e compatível com as ferramentas comerciais e produtividade que sua
            empresa já utiliza.
          </p>
        </div>

        {/* Visualização de Pipeline Unificado — Fluxo de Pacotes Luminosos com Desvio Fluido */}
        <B360UnifiedPipelineFlow />

        <div className="b360-integrations" role="list" aria-label="Integrações disponíveis">
          {ADAPTIVE_INTEGRATIONS.map((integ) => (
            <article key={integ.name} className="b360-integration-card" role="listitem" aria-label={integ.name}>
              <div className="b360-integration-header">
                <div className="b360-integration-title">
                  <img src={integ.icon} alt={`Logotipo ${integ.name}`} loading="lazy" decoding="async" />
                  <h3>{integ.name}</h3>
                </div>
                {integ.statusLabel ? (
                  <span className={`b360-status-pill ${integ.status}`}>
                    {integ.status === 'active' && <span className="b360-status-dot green" />}
                    {integ.status === 'in_dev' && <span className="b360-status-dot amber" />}
                    {integ.status === 'planned' && <span className="b360-status-dot slate" />}
                    <span>{integ.statusLabel}</span>
                  </span>
                ) : null}
              </div>
              <p>{integ.desc}</p>
            </article>
          ))}
        </div>
      </section>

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
        <div className="b360-trust-seals" aria-label="Garantias de segurança e conformidade">
          <div className="b360-seal-item">
            <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            <span>Controle de acesso por papel</span>
          </div>
          <div className="b360-seal-item">
            <Lock className="w-5 h-5 text-cyan-400" aria-hidden="true" />
            <span>Isolamento por organização</span>
          </div>
          <div className="b360-seal-item">
            <CheckCircle2 className="w-5 h-5 text-purple-400" aria-hidden="true" />
            <span>Consentimento e opt-out registrados</span>
          </div>
          <div className="b360-seal-item">
            <Award className="w-5 h-5 text-amber-400" aria-hidden="true" />
            <span>Trilha de auditoria de ações</span>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* SEÇÃO 4: FORMULÁRIO OBJETIVO DE CONVERSÃO (DEMONSTRAÇÃO PRÁTICA)  */}
      {/* ================================================================= */}
      <section className="b360-lead-capture-wrapper" id="demonstracao" aria-label="Solicitar demonstração">
        <div className="b360-lead-card">
          <div className="b360-lead-grid">
            {/* Bloco de Benefícios da Sessão */}
            <div>
              <div className="b360-eyebrow">SESSÃO PRÁTICA EXCLUSIVA</div>
              <h2 className="text-2xl sm:text-3xl font-extrabold mb-3">
                Veja sua operação comercial operando em 360°.
              </h2>
              <p className="text-sm text-slate-300 dark:text-slate-400 leading-relaxed mb-6">
                Em 25 minutos, nosso arquiteto de receita mostrará como identificar gargalos no seu
                funil e como o copiloto de IA apoia a equipe com aprovação humana.
              </p>

              <div className="space-y-3.5 mb-6">
                <div className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 text-[#00D4FF] text-xs font-bold">
                    ✓
                  </span>
                  <div>
                    <strong className="text-xs font-bold text-slate-200 block">
                      Demonstração sem slides genéricos
                    </strong>
                    <span className="text-xs text-slate-400">
                      Análise direta de cenários aplicados ao seu modelo de negócio.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pink-500/20 text-[#FF2D9B] text-xs font-bold">
                    ✓
                  </span>
                  <div>
                    <strong className="text-xs font-bold text-slate-200 block">
                      Simulação de ROI e Previsibilidade
                    </strong>
                    <span className="text-xs text-slate-400">
                      Estimativa ilustrativa de receita recuperável em um horizonte de 90 dias.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold">
                    ✓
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

              <div className="p-3.5 rounded-xl border border-cyan-500/20 bg-cyan-950/20 text-xs text-cyan-200 flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0 text-[#00D4FF]" aria-hidden="true" />
                <span>Sessão assistida por um especialista de operações comerciais.</span>
              </div>
            </div>

            {/* Bloco do Formulário ou Sucesso */}
            <div>
              {leadSubmitted ? (
                <div role="status" className="text-center py-8 space-y-4 rounded-2xl bg-slate-900/80 dark:bg-[#071322]/90 p-6 border border-emerald-500/30">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                  </div>
                  <h3 className="text-xl font-bold text-cyan-400">
                    Solicitação Recebida! · Sessão Solicitada com Sucesso
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-sm mx-auto">
                    Recebemos sua solicitação para <strong>{leadForm.email}</strong>. Nossa equipe
                    entrará em contato pelo e-mail informado
                    {leadForm.whatsapp.trim() !== '' ? ' ou WhatsApp' : ''} para agendar a
                    demonstração.
                  </p>
                  <div className="pt-2 flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={() => setLeadSubmitted(false)}
                      className="text-xs font-mono text-slate-400 hover:text-slate-200 underline"
                    >
                      Editar dados enviados
                    </button>
                  </div>
                </div>
              ) : (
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
                    <h3 className="text-base font-bold text-cyan-400">
                      Reserve sua Demonstração Técnica
                    </h3>
                    <p className="text-xs text-slate-400">
                      Preencha os dados essenciais para receber o acesso seguro:
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="lead-nome"
                      className="block text-xs font-mono text-slate-300 mb-1"
                    >
                      Nome Completo *
                    </label>
                    <input
                      id="lead-nome"
                      name="nome"
                      type="text"
                      autoComplete="name"
                      enterKeyHint="next"
                      required
                      aria-required="true"
                      minLength={2}
                      maxLength={120}
                      value={leadForm.nome}
                      onChange={(e) => setLeadForm({ ...leadForm, nome: e.target.value })}
                      placeholder="Ex: Mariana Albuquerque"
                      className="b360-form-input"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="lead-email"
                      className="block text-xs font-mono text-slate-300 mb-1"
                    >
                      E-mail Corporativo *
                    </label>
                    <input
                      id="lead-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      spellCheck={false}
                      autoCapitalize="none"
                      enterKeyHint="next"
                      required
                      aria-required="true"
                      maxLength={254}
                      value={leadForm.email}
                      onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                      placeholder="voce@suaempresa.com.br"
                      className="b360-form-input"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="lead-whatsapp"
                      className="block text-xs font-mono text-slate-300 mb-1"
                    >
                      WhatsApp Comercial com DDD (opcional)
                    </label>
                    <input
                      id="lead-whatsapp"
                      name="whatsapp"
                      type="tel"
                      autoComplete="tel"
                      inputMode="tel"
                      enterKeyHint="done"
                      pattern="[0-9()\-\s]{10,20}"
                      title="Informe DDD e número, ex.: (11) 99999-9999"
                      maxLength={20}
                      value={leadForm.whatsapp}
                      onChange={(e) => setLeadForm({ ...leadForm, whatsapp: e.target.value })}
                      placeholder="(11) 99999-9999"
                      className="b360-form-input"
                    />
                  </div>

                  <div>
                    <span id="lead-equipe-label" className="block text-xs font-mono text-slate-300 mb-1.5">
                      Tamanho da Equipe Comercial
                    </span>
                    <div className="b360-team-chips" role="group" aria-labelledby="lead-equipe-label">
                      {['1 a 5', '6 a 15', '16 a 50', '50+'].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setLeadForm({ ...leadForm, equipe: sz })}
                          aria-pressed={leadForm.equipe === sz}
                          className={`b360-chip-btn ${leadForm.equipe === sz ? 'active' : ''}`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-1">
                    <label className="flex items-start gap-2 text-xs text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={leadForm.consent}
                        name="consent"
                        onChange={(e) => setLeadForm({ ...leadForm, consent: e.target.checked })}
                        required
                        aria-required="true"
                        className="mt-0.5 rounded border-slate-700 text-[#00D4FF] focus:ring-[#00D4FF]"
                      />
                      <span>{LANDING_DEMO_CONSENT_TEXT}</span>
                    </label>
                  </div>

                  {leadError && (
                    <p role="alert" className="text-xs font-mono text-red-400 text-center">
                      {leadError}
                    </p>
                  )}

                  <div className="pt-2">
                    <button type="submit" disabled={leadLoading} aria-busy={leadLoading} className="b360-submit-cta">
                      {leadLoading
                        ? 'Enviando Solicitação...'
                        : 'SOLICITAR DEMONSTRAÇÃO GRATUITA →'}
                    </button>
                    <p className="mt-2 text-center text-xs font-mono text-slate-400">
                      <Lock className="inline w-3 h-3 mr-1" aria-hidden="true" />
                      Cancelamento a qualquer momento · Dados protegidos
                    </p>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="b360-final-cta" aria-label="Chamada final">
        <div className="b360-eyebrow">OPERAÇÃO COMERCIAL CONECTADA</div>
        <h2>Coloque sua operação comercial sob comando.</h2>
        <p>
          Explore a experiência do Birth Hub 360° e descubra como dados, equipe e execução se
          trabalham juntos em uma única plataforma.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-4">
          <a
            href="#demonstracao"
            className="b360-aurora"
            onClick={() =>
              trackHeroCtaPrimaryClick(abVariant, 'Garantir Demonstração Gratuita - Final')
            }
          >
            <span className="b360-aurora-inner">
              Garantir Demonstração Gratuita <span aria-hidden="true">→</span>
            </span>
          </a>
          <button type="button" onClick={handleOpenRoiSimulator} className="b360-hero-pill-btn">
            Simular ROI Comercial ↗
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
          </button>
        </div>
      </section>
    </div>
  );
}
