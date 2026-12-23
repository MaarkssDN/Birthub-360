import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  RotateCcw,
} from 'lucide-react';
import { useState } from 'react';
import { useId } from 'react';

import { B360CountUp } from '../../components/CinematicFX.js';
import { BH360LogoMark, COMMAND_MODULES } from './landing360.data.js';

interface Landing360CommandCenterProps {
  handleOpenModal: (title: string, desc: string, pillarNum?: string) => void;
  onBackToPublic?: () => void;
}

const FUNNEL_STAGES = [
  'Prospecção',
  'Qualificação',
  'Proposta',
  'Negociação',
  'Fechamento',
] as const;

/**
 * MODO 2: DEMONSTRAÇÃO INTERATIVA
 * Começa de forma coerente no mesmo negócio #1042 exibido no hero,
 * percorrendo em sequência: por que parou → recomendação → aplicação simulada → efeito no funil.
 * O painel geral (Centro de Comando) fica disponível como aba opcional de exploração.
 */
export function Landing360CommandCenter({
  handleOpenModal,
  onBackToPublic,
}: Landing360CommandCenterProps) {
  const [activeTab, setActiveTab] = useState<'deal1042' | 'overview'>('deal1042');
  const [applied, setApplied] = useState(false);

  const activeStageIndex = applied ? 3 : 2; // Proposta (2) → Negociação (3)
  const progressPct = ((activeStageIndex + 1) / FUNNEL_STAGES.length) * 100;

  return (
    <div className="b360-shell b360-demo-shell">
      {/* Barra superior da demonstração */}
      <div className="b360-demo-topbar">
        <div className="b360-demo-topbar-left">
          {onBackToPublic && (
            <button
              type="button"
              className="b360-demo-back-btn"
              onClick={onBackToPublic}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Voltar à página pública</span>
            </button>
          )}
          <span className="b360-demo-sim-badge" role="note">
            Dados simulados · nenhuma conta real é alterada
export function Landing360CommandCenter({ handleOpenModal }: Landing360CommandCenterProps) {
  const captionId = useId();
    <figure className="b360-shell b360-dashboard-layout" aria-labelledby={captionId}>
      {/* Sidebar */}
      <aside className="b360-side" aria-label="Módulos da Plataforma">
        <div className="b360-side-brand">
          <BH360LogoMark size={28} />
    <div className="b360-shell b360-dashboard-layout">
          <BH360LogoMark size={28} decorative />
          <span className="font-bold b360-sidebar-wordmark">
            Birth Hub <strong className="text-pink-500">360°</strong>
          </span>
        </div>
    <div className="b360-shell b360-dashboard-layout">
      {/* Sidebar */}
      <nav className="b360-side" aria-label="Módulos da Plataforma">
        <div className="b360-side-brand">
          <BH360LogoMark size={28} />
          <span className="font-bold b360-sidebar-wordmark">
            Birth Hub <strong className="text-pink-500">360°</strong>
        <small>PRINCIPAL</small>
        <button
          type="button"
          className="b360-active"
          aria-current="page"
          onClick={() =>
            handleOpenModal(
              'Command Center',
              'Centro unificado de operações de receita e monitoramento operacional.',
            )
          }
        >
          <span className="b360-dot" /> Command Center
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Inteligência Comercial',
              'Copiloto de IA, Next Best Action (NBA), diagnóstico de gargalos e recomendações de deals.',
            )
          }
        >
          ✧ Inteligência
          <span aria-hidden="true">✧</span> Inteligência
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'CRM 360°',
              'Pipeline unificado, visualização de negócios por valor e previsão ponderada.',
            )
          }
        >
          ▦ CRM
              'CRM & BI 360°',
              'Pipeline unificado, visualização de negócios por valor, previsão ponderada e telemetria.',
          ▦ CRM & BI
          <span aria-hidden="true">▦</span> CRM & BI
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Prospecção B2B',
              'Enriquecimento de contas a partir de dados cadastrais e sinais comerciais registrados.',
              'Mapeamento de empresas no Brasil, descoberta de sócios e decisores, qualificação de ICP.',
            )
          }
        >
          ◎ Prospecção
          <span aria-hidden="true">◎</span> Prospecção
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Automações',
              'Regras de automação, cadências de follow-up e sincronização de eventos pelos conectores disponíveis.',
              'Gatilhos Multi-CRM, cadências automáticas de follow-up e sincronização de eventos.',
            )
          }
        >
          ⌘ Automações
              'Gatilhos Multi-CRM, cadências automáticas de follow-up e sincronização de eventos.',
          <span aria-hidden="true">⌘</span> Automações
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'WhatsApp',
              'Conversas registradas na linha do tempo do contato, com opt-in auditável.',
            )
          }
        >
          ◈ WhatsApp
              'VoiceHub',
              'Telefonia corporativa em nuvem, discador automático e transcrição com inteligência artificial.',
          ◈ VoiceHub
          <span aria-hidden="true">◈</span> VoiceHub
        </button>
        <small>CONTROLE</small>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Governança & RLS',
              'Isolamento por organização, controle de papéis e gestão de consentimento.',
              'Isolamento multi-tenant estrito, controle de papéis (RBAC) e governança de privacidade LGPD.',
            )
          }
        >
          ◉ Governança
          <span aria-hidden="true">◉</span> Governança
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Central de Integrações',
              'Conectores disponíveis hoje: Bitrix24, WhatsApp Oficial e webhooks.',
              'Conectores para Bitrix24, Salesforce, HubSpot, WhatsApp Oficial e webhooks customizados.',
            )
          }
        >
          ⥈ Integrações
        </button>
      </nav>
      </aside>

        <div className="b360-demo-tabs" role="tablist" aria-label="Modos da demonstração">
      {/* Conteúdo Central do Command Center */}
      <div>
        <div className="b360-dash-header">
          <div>
            <div className="b360-eyebrow">SEU CENTRO DE OPERAÇÕES</div>
            <h1>Command Center</h1>
            <p>Pipeline, operações e indicadores em uma única tela.</p>
          </div>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'deal1042'}
            className={`b360-demo-tab ${activeTab === 'deal1042' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('deal1042')}
          >
            Oportunidade #1042
          </button>
        </div>

        {/* Card do Supervisor On-line */}
        <section className="b360-supervisor">
          <div className="b360-eyebrow">COPILOTO COMERCIAL</div>
          <h2>O que vamos conquistar hoje?</h2>
          <p>
            Veja as ações prioritárias do pipeline e as recomendações do copiloto no contexto
            de cada conta.
          </p>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={`b360-demo-tab ${activeTab === 'overview' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('overview')}
          >
            Explorar Centro de Comando
            onClick={() =>
              handleOpenModal(
                'Ver ações prioritárias',
                'A fila priorizada mostra a próxima ação de cada negociação, com aprovação humana para ações de alto impacto.',
              )
            }
            <span className="b360-aurora-inner">Ver ações prioritárias →</span>
          </button>
            <span className="b360-aurora-inner">Iniciar missão <span aria-hidden="true">→</span></span>
        </section>

        {/* Métricas Operacionais */}
        <div className="b360-metrics">
          <div className="b360-metric">
            <small>Missões · simulação</small>
            <strong>
              <B360CountUp to={128} />
            </strong>
            <span>● Operação contínua</span>
            <span><span aria-hidden="true">●</span> Operação contínua</span>
          </div>
          <div className="b360-metric">
            <small>Agentes · catálogo público</small>
            <strong>
              <B360CountUp to={20} suffix=" +" />
            </strong>
            <span>● Copiloto Supervisor</span>
            <span><span aria-hidden="true">●</span> Copiloto Supervisor</span>
          </div>
          <div className="b360-metric">
            <small>Oportunidades · simulação</small>
            <strong>
              <B360CountUp to={86} />
            </strong>
            <span>● Cenário ilustrativo</span>
            <span><span aria-hidden="true">●</span> Cenário ilustrativo</span>
          </div>
        </div>

        {/* Módulos do Sistema */}
        <div className="b360-sectionhead" style={{ margin: '36px 0 20px', textAlign: 'left' }}>
          <div className="b360-eyebrow">EXPLORE A PLATAFORMA</div>
          <h2>Onze módulos integrados</h2>
          <p style={{ margin: 0 }}>
            Clique em qualquer módulo para inspecionar os recursos e capacidades integradas.
          </p>
        </div>

        <div className="b360-modules">
          {COMMAND_MODULES.map((mod) => (
            <button
              key={mod.name}
              type="button"
              className="b360-module"
              onClick={() => handleOpenModal(mod.name, mod.modalDesc)}
            >
              <span className="b360-ico" aria-hidden="true">{mod.ico}</span>
              <span className="b360-ico">{mod.ico}</span>
              <b>{mod.name}</b>
              <span>{mod.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ABA PRINCIPAL: OPORTUNIDADE #1042 (COERENTE COM O HERO) */}
      {activeTab === 'deal1042' && (
        <section
          className="b360-demo-deal-panel"
          aria-labelledby="b360-demo-deal-title"
        >
          <div className="b360-demo-deal-header">
            <div>
              <div className="b360-eyebrow">DEMONSTRAÇÃO GUIADA · DADOS SIMULADOS</div>
              <h1 id="b360-demo-deal-title" className="b360-demo-title">
                Oportunidade #1042 · Proposta enviada
              </h1>
              <p className="b360-demo-subtitle">
                Acompanhe o mesmo negócio do hero em quatro passos: diagnóstico do travamento,
                recomendação prática, aplicação simulada e impacto imediato no funil.
              </p>
            </div>
            <div className="b360-demo-deal-value tabular-nums">
              <small>Valor simulado</small>
              <strong>R$ 145.000</strong>
              <span>Origem: Bitrix24 + WhatsApp</span>
            </div>
          </div>

          <div className="b360-demo-steps-grid">
            {/* Passo 1: Por que parou */}
            <article className="b360-demo-step-card">
              <div className="b360-demo-step-head">
                <span className="b360-demo-step-num">01</span>
                <span className="b360-demo-step-tag is-warn">
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  Por que parou
                </span>
              </div>
              <h2>Sem retorno há 4 dias após a reunião técnica</h2>
              <p>
                A proposta comercial foi enviada após a demonstração técnica, mas não há resposta
                do decisor no WhatsApp nem registro de retorno por telefone.
              </p>
            </article>

            {/* Passo 2: Recomendação */}
            <article className="b360-demo-step-card">
              <div className="b360-demo-step-head">
                <span className="b360-demo-step-num">02</span>
                <span className="b360-demo-step-tag is-info">
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  Recomendação
                </span>
              </div>
              <h2>Retomar contato com foco em dúvidas de escopo</h2>
              <p>
                Enviar mensagem objetiva ao decisor técnico por WhatsApp ou ligação curta,
                confirmar dúvidas pendentes e propor alinhamento de aprovação nesta semana.
              </p>
            </article>

            {/* Passo 3: Aplicação simulada */}
            <article className="b360-demo-step-card">
              <div className="b360-demo-step-head">
                <span className="b360-demo-step-num">03</span>
                <span className={`b360-demo-step-tag ${applied ? 'is-ok' : 'is-neutral'}`}>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Aplicação simulada
                </span>
              </div>
              <h2>
                {applied
                  ? 'Ação registrada na linha do tempo simulada'
                  : 'Pronto para testar a recomendação no funil'}
              </h2>
              <p>
                {applied
                  ? 'Follow-up criado no cenário de demonstração, responsável notificado e etapa atualizada de Proposta para Negociação.'
                  : 'Ao clicar abaixo, você simula a aplicação da ação recomendada sem alterar nenhum dado real.'}
              </p>
              <div className="b360-demo-step-actions">
                <button
                  type="button"
                  className={`b360-demo-apply-btn ${applied ? 'is-applied' : ''}`}
                  onClick={() => setApplied((prev) => !prev)}
                >
                  {applied ? (
                    <>
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      <span>Reverter simulação</span>
                    </>
                  ) : (
                    <>
                      <span>Aplicar recomendação na simulação</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </article>

            {/* Passo 4: Efeito no funil */}
            <article className="b360-demo-step-card">
              <div className="b360-demo-step-head">
                <span className="b360-demo-step-num">04</span>
                <span className={`b360-demo-step-tag ${applied ? 'is-ok' : 'is-info'}`}>
                  Efeito no funil
                </span>
              </div>
              <h2>
                {applied
                  ? 'Etapa 4 de 5 · Em negociação (simulado)'
                  : 'Etapa 3 de 5 · Proposta parada há 4 dias'}
              </h2>
              <div className="b360-demo-funnel">
                <div className="b360-demo-progress-track" aria-hidden="true">
                  <div
                    className="b360-demo-progress-fill"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <ol className="b360-demo-stage-list">
                  {FUNNEL_STAGES.map((stage, idx) => {
                    const state =
                      idx < activeStageIndex
                        ? 'done'
                        : idx === activeStageIndex
                          ? 'current'
                          : 'upcoming';
                    return (
                      <li key={stage} className={`b360-demo-stage is-${state}`}>
                        <span className="b360-demo-stage-dot" aria-hidden="true" />
                        <span>{stage}</span>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <p className="b360-demo-effect-note">
                {applied
                  ? 'Resultado ilustrativo: negócio saiu da estagnação e avançou para Negociação com próxima tarefa agendada.'
                  : 'Aplique a recomendação no passo 3 para visualizar o avanço simulado da oportunidade no funil.'}
              </p>
            </article>
          </div>
        </section>
      )}

      {/* ABA OPCIONAL: VISÃO GERAL DO CENTRO DE COMANDO */}
      {activeTab === 'overview' && (
        <div className="b360-dashboard-layout">
          <aside className="b360-side" aria-label="Módulos da Plataforma">
            <div className="b360-side-brand">
              <BH360LogoMark size={32} />
              <span className="font-bold b360-sidebar-wordmark">
                Birth Hub <strong className="text-pink-500">360°</strong>
              </span>
            </div>
            <small>PRINCIPAL</small>
            <button
              type="button"
              className="b360-active"
              onClick={() =>
                handleOpenModal(
                  'Centro de Comando',
                  'Centro unificado de operações de receita e monitoramento operacional.',
                )
              }
            >
              <span className="b360-dot" /> Centro de Comando
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'Inteligência Comercial',
                  'Diagnóstico de gargalos e recomendações de próximas ações para negociações.',
                )
              }
            >
              ✧ Inteligência
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'CRM e BI 360°',
                  'Pipeline unificado, visualização de negócios por valor, previsão ponderada e indicadores.',
                )
              }
            >
              ▦ CRM e BI
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'Prospecção B2B',
                  'Mapeamento de empresas no Brasil, descoberta de decisores e qualificação de perfil ideal.',
                )
              }
            >
              ◎ Prospecção
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'Automações',
                  'Gatilhos de CRM, cadências automáticas de acompanhamento e sincronização de eventos.',
                )
              }
            >
              ⌘ Automações
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'Telefonia e Voz',
                  'Telefonia corporativa em nuvem, discador automático e transcrição de chamadas.',
                )
              }
            >
              ◈ Telefonia e Voz
            </button>
            <small>CONTROLE</small>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'Governança e RLS',
                  'Isolamento multi-tenant no banco, controle de papéis e governança de privacidade LGPD.',
                )
              }
            >
              ◉ Governança
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenModal(
                  'Central de Integrações',
                  'Conectores disponíveis (Bitrix24, WhatsApp, VoiceHub, Webhooks) e integrações em homologação ou planejadas.',
                )
              }
            >
              ⥈ Integrações
            </button>
          </aside>

          <div>
            <div className="b360-dash-header">
              <div>
                <div className="b360-eyebrow">EXPLORAÇÃO OPCIONAL · DADOS SIMULADOS</div>
                <h1>Centro de Comando</h1>
                <p>Operações, módulos e indicadores ilustrativos em uma única tela.</p>
              </div>
              <button
                className="b360-demo-apply-btn"
                type="button"
                onClick={() =>
                  handleOpenModal(
                    'Nova ação comercial',
                    'Defina o objetivo operacional: acompanhamento, revisão de gargalos ou cadência multicanal.',
                  )
                }
              >
                <span>+ Nova ação</span>
              </button>
            </div>

            <section className="b360-supervisor">
              <div className="b360-eyebrow">PAINEL DE PRIORIZAÇÃO</div>
              <h2>O que vamos conquistar hoje?</h2>
              <p>
                Descreva seu objetivo de vendas. O painel organiza o pipeline, destaca gargalos e
                prioriza as próximas ações da equipe.
              </p>
              <button
                className="b360-demo-apply-btn"
                type="button"
                onClick={() => setActiveTab('deal1042')}
              >
                <span>Voltar à Oportunidade #1042 →</span>
              </button>
            </section>

            <div className="b360-metrics">
              <div className="b360-metric">
                <small>Ações · simulação</small>
                <strong>
                  <B360CountUp to={128} />
                </strong>
                <span>● Cenário ilustrativo</span>
              </div>
              <div className="b360-metric">
                <small>Módulos · catálogo público</small>
                <strong>
                  <B360CountUp to={11} />
                </strong>
                <span>● Arquitetura modular</span>
              </div>
              <div className="b360-metric">
                <small>Oportunidades · simulação</small>
                <strong>
                  <B360CountUp to={86} />
                </strong>
                <span>● Cenário ilustrativo</span>
              </div>
            </div>

            <div className="b360-sectionhead" style={{ margin: '36px 0 20px', textAlign: 'left' }}>
              <div className="b360-eyebrow">EXPLORE A PLATAFORMA</div>
              <h2>Onze módulos integrados</h2>
              <p style={{ margin: 0 }}>
                Clique em qualquer módulo para inspecionar os recursos e capacidades.
              </p>
            </div>

            <div className="b360-modules">
              {COMMAND_MODULES.map((mod) => (
                <button
                  key={mod.name}
                  type="button"
                  className="b360-module"
                  onClick={() => handleOpenModal(mod.name, mod.modalDesc)}
                >
                  <span className="b360-ico">{mod.ico}</span>
                  <b>{mod.name}</b>
                  <span>{mod.desc}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
      <figcaption id={captionId} className="sr-only">
        Painel Command Center ilustrativo — cenário demonstrativo com indicadores de simulação.
      </figcaption>
    </figure>
  );
}
