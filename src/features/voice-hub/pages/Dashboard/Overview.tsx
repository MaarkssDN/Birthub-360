import { Code, Database, Server, ShieldCheck, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { logger } from '../../../../lib/logger.js';
import {
  Button,
  Card,
  EmptyState,
  Modal,
  Spinner,
  ToastContainer,
  Tooltip,
  useToast,
} from '../../components/design-system/index.js';
import {
  type AgentRecord,
  type CallLogEntry,
  calculateChecklistProgress,
  deriveOverviewMetrics,
  type FetchStatus,
  formatMs,
  formatTokens,
  formatUsd,
  type MetricEntry,
  type ReadyChecks,
} from './overviewMetrics.js';
import {
  AgentsCard,
  CallsLogCard,
  OnboardingPanel,
  PendingAlertsCard,
  PlatformStatusCard,
  QuickActionsGrid,
} from './overviewSections.js';
import { RealStatCard } from './overviewWidgets.js';

interface FetchSlice<T> {
  status: FetchStatus;
  data: T;
}

export default function RebuiltExecutiveOverview() {
  const navigate = useNavigate();
  const { toasts, showToast } = useToast();
  const today = new Date();

  // Onboarding Checklist — real, persisted server-side (GET/POST /api/onboarding). Kept `null`
  // until the first fetch resolves so we never render the server's default checklist as if it
  // had already been confirmed loaded (avoids a flash of "done" state before real data arrives).
  const [checklist, setChecklist] = useState<Record<string, boolean> | null>(null);
  const [checklistError, setChecklistError] = useState(false);

  const [callsState, setCallsState] = useState<FetchSlice<CallLogEntry[]>>({
    status: 'loading',
    data: [],
  });
  const [agentsState, setAgentsState] = useState<FetchSlice<AgentRecord[]>>({
    status: 'loading',
    data: [],
  });
  const [readyState, setReadyState] = useState<{
    status: FetchStatus;
    checks: ReadyChecks | null;
  }>({
    status: 'loading',
    checks: null,
  });
  // Real, tenant-scoped rows from GET /api/metrics — a single fetch, filtered client-side into the
  // SLA samples (platform_ready_check) and the AI cost/tokens/latency cards below. See
  // .agents/handoffs/onda-4/10-para-02-sla-telemetria-overview.md and
  // .agents/handoffs/onda-4/04-para-02-telemetria-custo-ia-disponivel.md. Never a fabricated value.
  const [metricsState, setMetricsState] = useState<FetchSlice<MetricEntry[]>>({
    status: 'loading',
    data: [],
  });

  const fetchCalls = useCallback(async (signal?: AbortSignal) => {
    setCallsState((prev) => ({ ...prev, status: 'loading' }));
    try {
      const res = await fetch('/api/call-logs', { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCallsState({ status: 'ready', data: Array.isArray(data.callLogs) ? data.callLogs : [] });
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      logger.error({ err }, 'Error loading call logs');
      setCallsState((prev) => ({ ...prev, status: 'error' }));
    }
  }, []);

  const fetchAgents = useCallback(async (signal?: AbortSignal) => {
    setAgentsState((prev) => ({ ...prev, status: 'loading' }));
    try {
      const res = await fetch('/api/agents', { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setAgentsState({ status: 'ready', data: Array.isArray(data.agents) ? data.agents : [] });
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      logger.error({ err }, 'Error loading agents');
      setAgentsState((prev) => ({ ...prev, status: 'error' }));
    }
  }, []);

  const fetchReady = useCallback(async (signal?: AbortSignal) => {
    setReadyState((prev) => ({ ...prev, status: 'loading' }));
    try {
      const res = await fetch('/api/ready', { signal });
      const data = await res.json();
      setReadyState({ status: 'ready', checks: data.checks ?? null });
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      logger.error({ err }, 'Error loading platform readiness');
      setReadyState({ status: 'error', checks: null });
    }
  }, []);

  // GET /api/metrics is tenant-scoped (requireTenant) and mixes several event names (ai_call_*,
  // platform_ready_check, …) — fetched once here and filtered client-side per card below.
  const fetchMetrics = useCallback(async (signal?: AbortSignal) => {
    setMetricsState((prev) => ({ ...prev, status: 'loading' }));
    try {
      const res = await fetch('/api/metrics', { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const allMetrics: MetricEntry[] = Array.isArray(data.metrics) ? data.metrics : [];
      setMetricsState({ status: 'ready', data: allMetrics });
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      logger.error({ err }, 'Error loading metrics');
      setMetricsState((prev) => ({ ...prev, status: 'error' }));
    }
  }, []);

  useEffect(() => {
    // Abort on unmount: prevents setState-after-unmount and cancels in-flight requests when the
    // operator navigates away mid-load (long sessions, slow networks).
    const controller = new AbortController();
    const { signal } = controller;

    const fetchChecklist = async () => {
      try {
        const res = await fetch('/api/onboarding', { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setChecklist(data.checklist ?? {});
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        logger.error({ err }, 'Error loading onboarding checklist from database');
        setChecklistError(true);
        setChecklist({});
      }
    };

    // All five fetches handle their own errors internally (try/catch → status 'error'); they are
    // fire-and-forget on mount, so mark them explicitly ignored — an unhandled rejection here
    // would be a real bug (SonarQube typescript:S9383).
    void fetchChecklist();
    void fetchCalls(signal);
    void fetchAgents(signal);
    void fetchReady(signal);
    void fetchMetrics(signal);

    return () => controller.abort();
  }, [fetchCalls, fetchAgents, fetchReady, fetchMetrics]);

  const updateChecklist = async (key: string, value: boolean) => {
    if (!checklist) return;
    const updated = { ...checklist, [key]: value };
    setChecklist(updated);
    showToast(
      `Checklist atualizado! Progresso atualizado para ${Math.round(calculateChecklistProgress(updated))}%`,
      'info',
    );

    try {
      const res = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checklist: updated }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err: any) {
      logger.error({ err }, 'Error saving onboarding checklist to database');
      showToast('Não foi possível salvar o checklist no servidor. Tente novamente.', 'error');
    }
  };

  // Active onboarding tab/wizard step
  const [wizardStep, setWizardStep] = useState(0);
  const [wizardCollapsed, setWizardCollapsed] = useState(false);

  // Modals for Quick Actions
  const [activeActionModal, setActiveActionModal] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'kpis' | 'audit' | 'analytics'>('kpis');

  // Quick action executor
  const handleExecuteQuickAction = (type: string) => {
    setActiveActionModal(null);

    if (type === 'agent') {
      showToast('Abrindo formulário de criação de agente...', 'info');
      navigate('/dashboard/agents/new');
    } else if (type === 'telephony') {
      navigate('/dashboard/telephony');
    } else if (type === 'test') {
      navigate('/dashboard/playground');
    } else if (type === 'knowledge') {
      navigate('/dashboard/knowledge');
    }
  };

  // ---- Real, derived metrics (no fabricated numbers) — pure helpers in overviewMetrics.ts ----
  const derived = deriveOverviewMetrics(callsState.data, agentsState.data, metricsState.data);
  const {
    totalAgents,
    agentsWithPhone,
    totalCalls,
    callsToday,
    completedCalls,
    completionRate,
    avgDuration,
    parsedDurationCount,
    slaUptimePercent,
    slaCaption,
    aiTotalCost,
    aiTotalTokens,
    aiAvgLatency,
    aiCallCount,
  } = derived;

  const today = new Date();

  return (
    <div className="space-y-8 animate-slide-up text-left">
      <OverviewHeader readyState={readyState} today={today} />

      <OverviewQuickActions onActionModal={setActiveActionModal} />

      {/* QUICK ACTIONS GRID */}
      <QuickActionsGrid
        onCreateAgent={() => setActiveActionModal('agent')}
        onViewAnalytics={() => navigate('/dashboard/analytics')}
        onOpenPlayground={() => navigate('/dashboard/playground')}
        onNewKnowledge={() => navigate('/dashboard/knowledge')}
      />

      {/* COMPACT ONBOARDING WIZARD & CHECKLIST */}
      <OnboardingPanel
        checklist={checklist}
        checklistError={checklistError}
        wizardStep={wizardStep}
        onWizardStep={setWizardStep}
        wizardCollapsed={wizardCollapsed}
        onCollapse={() => setWizardCollapsed(true)}
        progress={calculateChecklistProgress(checklist)}
        onUpdateChecklist={updateChecklist}
      />

      {/* DASHBOARD TAB SELECTOR */}
      <div className="flex border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('kpis')}
          className={`px-5 py-3 font-bold text-sm border-b-2 transition-all ${
            activeTab === 'kpis'
              ? 'border-brand text-brand'
              : 'border-transparent text-slate-550 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Visão Geral
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`px-5 py-3 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'audit'
              ? 'border-brand text-brand'
              : 'border-transparent text-slate-550 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Relatório de UX Audit
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`px-5 py-3 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'analytics'
              ? 'border-brand text-brand'
              : 'border-transparent text-slate-550 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Analytics de Produto
        </button>
      </div>

      {activeTab === 'kpis' && (
        <div className="space-y-8 animate-fade-in">
          {/* REAL, COUNTABLE KPIS — derived from GET /api/agents and GET /api/call-logs.
              Disponibilidade (SLA) is real too (GET /api/metrics, platform_ready_check — Agente 10,
              see handoff onda-4/10-para-02-sla-telemetria-overview.md): a periodic sample, not a
              continuous measurement, documented as such via its tooltip/caption below.
              AI cost/tokens/latency now real too (GET /api/metrics, ai_call_* — Agente 04, see
              handoff onda-4/04-para-02-telemetria-custo-ia-disponivel.md), rendered further below.
              CSAT still has no real data source (product decision pending) — kept as an explicit
              empty card, never a fabricated number. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <RealStatCard
              title="Agentes Cadastrados"
              status={agentsState.status}
              value={String(totalAgents)}
              caption={`${agentsWithPhone} com telefonia conectada`}
              tooltip="Total de agentes de voz cadastrados nesta organização"
              onClick={() => navigate('/dashboard/agents')}
            />
            <RealStatCard
              title="Chamadas Registradas"
              status={callsState.status}
              value={String(totalCalls)}
              caption={totalCalls >= 100 ? 'Últimas 100 registradas' : 'Total no histórico'}
              tooltip="Total de chamadas registradas para esta organização"
            />
            <RealStatCard
              title="Chamadas Hoje"
              status={callsState.status}
              value={String(callsToday)}
              caption={today.toLocaleDateString('pt-BR')}
              tooltip="Chamadas registradas com timestamp de hoje"
            />
            <RealStatCard
              title="Duração Média"
              status={callsState.status}
              value={avgDuration ?? '—'}
              caption={
                avgDuration
                  ? `${parsedDurationCount} chamadas com duração válida`
                  : 'Sem dados suficientes'
              }
              tooltip="Média calculada a partir das durações registradas"
            />
            <RealStatCard
              title="Taxa de Conclusão"
              status={callsState.status}
              value={completionRate !== null ? `${completionRate.toFixed(0)}%` : '—'}
              caption={
                completionRate !== null
                  ? `${completedCalls} de ${totalCalls} concluídas`
                  : 'Sem chamadas registradas'
              }
              tooltip="Percentual de chamadas com status Concluído"
            />
            <RealStatCard
              title="Disponibilidade (SLA)"
              status={metricsState.status}
              value={slaUptimePercent !== null ? `${slaUptimePercent.toFixed(2)}%` : '—'}
              caption={slaCaption}
              tooltip="Uptime aproximado da plataforma (Postgres + Redis), calculado a partir de checagens reais amostradas a cada 5 minutos — não é uma medição contínua: uma indisponibilidade mais curta que o intervalo entre amostras pode não aparecer aqui."
            />
          </div>

          {/* Telemetria de IA (custo, tokens, latência) — real, agregada de GET /api/metrics
              (eventos ai_call_cost_usd / ai_call_tokens / ai_call_latency_ms, gravados por
              lib/voice-runtime/providers/LLMGateway.ts a cada chamada que efetivamente atingiu um
              provedor real). Ver .agents/handoffs/onda-4/04-para-02-telemetria-custo-ia-disponivel.md.
              CSAT e SLA de disponibilidade continuam com estado vazio/honesto — SLA já tem card
              próprio acima; CSAT não tem fonte de dado real definida ainda (decisão de produto
              pendente, fora do escopo desta onda). */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <RealStatCard
              title="Custo de IA (total)"
              status={metricsState.status}
              value={aiTotalCost !== null ? formatUsd(aiTotalCost) : '—'}
              caption={
                aiCallCount > 0
                  ? `${aiCallCount} chamada${aiCallCount === 1 ? '' : 's'} de IA registrada${aiCallCount === 1 ? '' : 's'}`
                  : 'Ainda sem chamadas de IA para esta organização'
              }
              tooltip="Soma do custo estimado (USD) de todas as chamadas de IA que atingiram um provedor com sucesso, reportado pelo LLM Gateway."
            />
            <RealStatCard
              title="Tokens consumidos"
              status={metricsState.status}
              value={aiTotalTokens !== null ? formatTokens(aiTotalTokens) : '—'}
              caption={
                aiCallCount > 0
                  ? `${aiCallCount} chamada${aiCallCount === 1 ? '' : 's'} de IA registrada${aiCallCount === 1 ? '' : 's'}`
                  : 'Ainda sem chamadas de IA para esta organização'
              }
              tooltip="Soma de tokens totais reportados pelas respostas reais dos provedores de IA (não é uma estimativa pré-chamada)."
            />
            <RealStatCard
              title="Latência média de IA"
              status={metricsState.status}
              value={aiAvgLatency !== null ? formatMs(aiAvgLatency) : '—'}
              caption={
                aiCallCount > 0
                  ? `Média de ${aiCallCount} chamada${aiCallCount === 1 ? '' : 's'}`
                  : 'Ainda sem chamadas de IA para esta organização'
              }
              tooltip="Latência média real do processamento completo de chamada de IA (do pedido até a resposta do provedor)."
            />
            <RealStatCard
              title="CSAT"
              status="ready"
              value="—"
              caption="Sem fonte de dado definida"
              tooltip="Satisfação do cliente (CSAT) ainda não tem mecanismo de coleta definido nesta plataforma (ex.: pesquisa pós-atendimento) — decisão de produto pendente. Nenhum número é exibido enquanto essa fonte não existir."
            />
          </div>

          {/* LOWER WIDGETS GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Column: Recent Activity */}
            <div className="lg:col-span-2 space-y-6">
              <CallsLogCard
                status={callsState.status}
                calls={callsState.data}
                onRefresh={() => fetchCalls()}
              />
              <AgentsCard
                status={agentsState.status}
                agents={agentsState.data}
                onViewAll={() => navigate('/dashboard/agents')}
                onRetry={() => fetchAgents()}
                onCreateAgent={() => navigate('/dashboard/agents/new')}
              />
            </div>

            {/* Right Column: Health & Alerts */}
            <div className="space-y-6">
              <PlatformStatusCard status={readyState.status} checks={readyState.checks} />
              <PendingAlertsCard
                agentsStatus={agentsState.status}
                agentsCount={agentsState.data.length}
                agentsWithPhone={agentsWithPhone}
                checklist={checklist}
              />
            </div>
          </div>
        </div>
      )}

      {activeTab === 'audit' && <OverviewAuditTab />}

      {/* TAB 3: PRODUCT ANALYTICS — honest placeholder; no funnel/usability-telemetry backend
          exists yet, so this used to show fabricated conversion percentages. */}
      {activeTab === 'analytics' && (
        <div className="space-y-6 animate-fade-in text-left">
          <EmptyState
            icon={<Code className="h-10 w-10" />}
            title="Analytics de produto ainda não instrumentado"
            description="Funil de ativação e telemetria de usabilidade (tempo de criação de agente, cliques por sessão, taxa de erro) dependem de um pipeline de eventos de produto que ainda não existe nesta plataforma. Quando existir, aparece aqui com dado real."
          />
        </div>
      )}

      <OverviewActionModal
        activeActionModal={activeActionModal}
        onClose={() => setActiveActionModal(null)}
        onConfirm={handleExecuteQuickAction}
      />

      <ToastContainer toasts={toasts} />
    </div>
  );
}
