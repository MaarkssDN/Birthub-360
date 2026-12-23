import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  CheckCircle2,
  Database,
  MessageSquare,
  PhoneCall,
  RotateCcw,
  Compass,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { BRAND } from '@/config/brand';
import { HeroOrbit360 } from './HeroOrbit360';

export interface HeroCommandCenterProps {
  statusMessage: string;
  onReplaySequence: () => void;
  onOpenCommandSandbox?: () => void;
}

interface SimulatedScenario {
  id: string;
  tabLabel: string;
  kicker: string;
  dealName: string;
  stageBadge: string;
  appliedBadge: string;
  channel: string;
  channelKind: 'crm' | 'whatsapp' | 'voice';
  reason: string;
  nextAction: string;
  eventLog: string;
  activeStageIndex: number; // 0..4
}

const SIMULATED_SCENARIOS: readonly SimulatedScenario[] = [
  {
    id: 'deal-1042',
    tabLabel: '#1042 · Proposta',
    kicker: 'NEGÓCIO PARADO · EXEMPLO',
    dealName: 'Oportunidade #1042',
    stageBadge: 'PROPOSTA · 4 DIAS',
    appliedBadge: 'NEGOCIAÇÃO · SIMULADO',
    channel: 'Bitrix24 + WhatsApp',
    channelKind: 'crm',
    reason: 'proposta enviada após reunião técnica, sem retorno do decisor há 4 dias.',
    nextAction:
      'Retomar contato com o decisor técnico por WhatsApp ou ligação e confirmar dúvidas do escopo enviado.',
    eventLog: 'Avançou de Proposta → Negociação · próximo contato registrado (simulação)',
    activeStageIndex: 2,
  },
  {
    id: 'deal-1088',
    tabLabel: '#1088 · WhatsApp',
    kicker: 'RETORNO PENDENTE · EXEMPLO',
    dealName: 'Oportunidade #1088',
    stageBadge: 'QUALIFICAÇÃO · 3 DIAS',
    appliedBadge: 'PROPOSTA · SIMULADO',
    channel: 'WhatsApp API',
    channelKind: 'whatsapp',
    reason: 'cliente pediu comparativo de implantação no WhatsApp e não recebeu resposta.',
    nextAction:
      'Enviar resumo objetivo de etapas de implantação e sugerir conversa de 15 minutos com o responsável.',
    eventLog: 'Avançou de Qualificação → Proposta · comparativo anexado (simulação)',
    activeStageIndex: 1,
  },
  {
    id: 'deal-1104',
    tabLabel: '#1104 · Ligação',
    kicker: 'DECISOR AUSENTE · EXEMPLO',
    dealName: 'Oportunidade #1104',
    stageBadge: 'NEGOCIAÇÃO · 5 DIAS',
    appliedBadge: 'FECHAMENTO · SIMULADO',
    channel: 'VoiceHub Telefonia',
    channelKind: 'voice',
    reason: 'última ligação gravada indicou pendência de aprovação financeira sem data marcada.',
    nextAction:
      'Ligar para o patrocinador do projeto com o histórico da última chamada e alinhar próximos passos.',
    eventLog: 'Avançou de Negociação → Fechamento · alinhamento agendado (simulação)',
    activeStageIndex: 3,
  },
] as const;

const PIPELINE_STAGES = [
  'Prospecção',
  'Qualificação',
  'Proposta',
  'Negociação',
  'Fechamento',
] as const;

export const HeroCommandCenter: React.FC<HeroCommandCenterProps> = ({
  statusMessage,
  onReplaySequence,
  onOpenCommandSandbox,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [selectedId, setSelectedId] = useState<string>(SIMULATED_SCENARIOS[0].id);
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});

  const scenario =
    SIMULATED_SCENARIOS.find((item) => item.id === selectedId) ?? SIMULATED_SCENARIOS[0];
  const simulationApplied = Boolean(appliedIds[scenario.id]);
  const currentStageIndex = simulationApplied
    ? Math.min(scenario.activeStageIndex + 1, PIPELINE_STAGES.length - 1)
    : scenario.activeStageIndex;
  const progressPercent = ((currentStageIndex + 1) / PIPELINE_STAGES.length) * 100;

  const toggleApplySimulation = () => {
    setAppliedIds((prev) => ({ ...prev, [scenario.id]: !prev[scenario.id] }));
  };

  const renderChannelIcon = (kind: SimulatedScenario['channelKind']) => {
    if (kind === 'whatsapp') return <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />;
    if (kind === 'voice') return <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />;
    return <Database className="w-3.5 h-3.5" aria-hidden="true" />;
  };

  return (
    <div className="bh-n1-stage">
      <HeroOrbit360 />

      <figure
        className="bh-n1-plate b360-hero-console"
        aria-label="Demonstração simulada do painel de acompanhamento comercial"
      >
        {/* Top bar */}
        <div className="bh-n1-plate-bar">
          <div className="bh-n1-plate-title-group">
            <img
              className="bh-n1-plate-icon"
              src={BRAND.logos.icon}
              alt=""
              width={32}
              height={32}
              aria-hidden="true"
              decoding="async"
              width={18}
              height={18}
            />
            <span className="bh-n1-plate-title">Centro de comando</span>
          </div>
          <span className="bh-n1-sim-badge" title="Interface ilustrativa com dados simulados">
            <span className="bh-n1-sim-dot" aria-hidden="true" />
            Dados simulados
          </span>
        </div>

        {/* Seletor interativo de cenários simulados (trilho horizontal único no mobile) */}
        <div
          className="bh-n1-scenario-tabs"
          role="tablist"
          aria-label="Cenários simulados de negociação"
        >
          {SIMULATED_SCENARIOS.map((item) => {
            const isSelected = item.id === scenario.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedId(item.id)}
                className={`bh-n1-scenario-tab ${isSelected ? 'is-selected' : ''}`}
              >
                {isSelected && (
                  <motion.span
                    layoutId={prefersReducedMotion ? undefined : 'bh-n1-scenario-pill'}
                    className="bh-n1-scenario-tab-bg"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                  />
                )}
                <span className="bh-n1-scenario-tab-label">{item.tabLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Transição causal: negócio parado → motivo → próxima ação → avanço real no stepper */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={scenario.id}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bh-n1-scenario-body"
          >
            {/* Band 1: Negócio parado + motivo */}
            <div className="bh-n1-band bh-n1-band-deal">
              <div className="bh-n1-deal-header">
                <div className="bh-n1-deal-id-block">
                  <span className="bh-n1-deal-kicker">{scenario.kicker}</span>
                  <strong className="bh-n1-deal-name">{scenario.dealName}</strong>
                </div>
                <span
                  className={`bh-n1-deal-stage ${simulationApplied ? 'is-applied' : ''}`}
                >
                  {simulationApplied ? scenario.appliedBadge : scenario.stageBadge}
                </span>
              </div>
              <p className="bh-n1-deal-context">
                <strong>Motivo:</strong> {scenario.reason}
              </p>
              <div className="bh-n1-deal-channel">
                {renderChannelIcon(scenario.channelKind)}
                <span>Origem simulada: {scenario.channel}</span>
              </div>
            </div>

            {/* Band 2: Próxima ação sugerida */}
            <div className="bh-n1-band bh-n1-band-copilot">
              <div className="bh-n1-copilot-head">
                <span className="bh-n1-copilot-tag">
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  Próxima ação sugerida
                </span>
                <span className="bh-n1-copilot-meta">Operação · Simulação</span>
              </div>
              <p className="bh-n1-copilot-body">{scenario.nextAction}</p>
              <div className="bh-n1-copilot-foot">
                <button
                  type="button"
                  className={`bh-n1-sim-apply-btn ${simulationApplied ? 'is-applied' : ''}`}
                  onClick={toggleApplySimulation}
                >
                  {simulationApplied ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Simulação aplicada ✓ · Reverter</span>
                    </>
                  ) : (
                    <span>Aplicar na simulação</span>
                  )}
                </button>
                <span className="bh-n1-copilot-note" role="status" aria-live="polite">
                  {simulationApplied
                    ? 'Ação registrada apenas nesta simulação.'
                    : 'Ação ilustrativa · sem dados reais'}
                </span>
              </div>

              <AnimatePresence initial={false}>
                {simulationApplied && (
                  <motion.div
                    initial={prefersReducedMotion ? false : { opacity: 0, height: 0, y: -4 }}
                    animate={{ opacity: 1, height: 'auto', y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, height: 0, y: -4 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="bh-n1-event-feed"
                    aria-live="polite"
                  >
                    <div className="bh-n1-event-feed-inner">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        <Activity className="inline w-3 h-3 mr-1" aria-hidden="true" />
                        {scenario.eventLog}
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Band 3: Etapas do funil com barra de progresso animada */}
            <div className="bh-n1-band bh-n1-band-pipeline">
              <div className="bh-n1-band-head">
                <span className="bh-n1-band-title">Etapas do funil</span>
                <span className="bh-n1-band-sub tabular-nums">
                  Etapa {currentStageIndex + 1} de {PIPELINE_STAGES.length} ativa
                </span>
              </div>
              <div className="bh-n1-progress-track" aria-hidden="true">
                <motion.div
                  className="bh-n1-progress-fill"
                  animate={{ width: `${progressPercent}%` }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 280, damping: 28 }
                  }
                />
              </div>
              <ol className="bh-n1-stepper" aria-label="Etapas do funil comercial">
                {PIPELINE_STAGES.map((stage, idx) => {
                  const isDone = idx < currentStageIndex;
                  const isActive = idx === currentStageIndex;
                  return (
                    <li
                      key={stage}
                      className={`bh-n1-step ${isDone ? 'is-done' : ''} ${isActive ? 'is-active' : ''}`}
                      aria-current={isActive ? 'step' : undefined}
                    >
                      <span className="bh-n1-step-node" aria-hidden="true" />
                      <span className="bh-n1-step-name">{stage}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </motion.div>
        </AnimatePresence>

        <div className="bh-n1-plate-controls">
          <button type="button" className="bh-n1-replay-btn" onClick={onReplaySequence}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Reproduzir sequência</span>
          </button>
          <span className="bh-n1-scene-status" role="status" aria-live="polite">
            {statusMessage}
          </span>
        </div>

        <figcaption className="bh-n1-plate-caption">
          <span>Interface ilustrativa · dados simulados</span>
          {onOpenCommandSandbox && (
            <button type="button" className="bh-n1-sandbox-link" onClick={onOpenCommandSandbox}>
              Abrir demo interativa →
            </button>
          )}
        </figcaption>
      </figure>
    </div>
  );
};
