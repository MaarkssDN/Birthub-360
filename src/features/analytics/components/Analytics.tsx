import { motion, useReducedMotion } from 'framer-motion';
import {
  BarChart3,
  Download,
  Flame,
  RefreshCw,
  Table2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BarChart, LineChart } from '../../../components/charts/index.js';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StaleDataIndicator,
} from '../../../components/feedback/index.js';
import { useUIState } from '../../../hooks/use-ui-state.js';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import { PageHeader } from '../../../components/ui/PageHeader.js';
import { EASE_OUT_EXPO, MOTION_DURATION } from '../../../lib/motion.js';
import {
  type AnalyticsDashboard,
  analyticsApi,
  formatMonthLabel,
  PERIOD_OPTIONS,
} from '../analytics.api.js';
import { CohortAnalysis } from './CohortAnalysis.js';
import {
  AgentPerformanceWidget,
  HeatmapWidget,
  LostReasonsWidget,
  TmqTile,
} from './DashboardExtensions.js';

function DecisionInstrument({
  label,
  value,
  previousValue,
  hint,
  tone,
  target,
}: {
  label: string;
  value: string;
  previousValue?: string;
  hint?: string;
  tone?: 'good' | 'critical' | 'neutral';
  target?: string;
}) {
  const toneClass =
    tone === 'good' ? 'text-[#22c55e]' : tone === 'critical' ? 'text-[#F87171]' : 'text-slate-200';

  const trend = previousValue && (
    <div className="flex items-center gap-1 text-[10px] font-semibold">
      {tone === 'good' ? (
        <>
          <TrendingUp className="w-3 h-3" />
          <span className="text-[#22c55e]">Tendência positiva</span>
        </>
      ) : tone === 'critical' ? (
        <>
          <TrendingDown className="w-3 h-3" />
          <span className="text-[#F87171]">Atenção necessária</span>
        </>
      ) : (
        <span className="text-slate-400">Estável</span>
      )}
    </div>
  );

  return (
    <Card
      variant="stat"
      padding="sm"
      className="relative overflow-hidden group/decision transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 bg-[#1C1D24] border-white/5"
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#8B7DFF]/40 to-transparent opacity-0 group-hover/decision:opacity-100 transition-opacity duration-700 z-20"
        aria-hidden="true"
      />
      <div className="absolute top-0 right-0 w-16 h-16 bg-[#8B7DFF]/5 rounded-bl-full pointer-events-none" />
      <div className="relative z-10">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</p>
        <p className={`text-2xl lg:text-3xl font-black mt-1 ${toneClass}`}>{value}</p>
        {target && <p className="text-[10px] text-slate-400 mt-0.5">Meta: {target}</p>}
        {trend && <div className="mt-1">{trend}</div>}
        {hint && <p className="text-[10px] text-slate-400 mt-1">{hint}</p>}
      </div>
    </Card>
  );
}

/** Tabela-gêmea de um gráfico: garante que nenhum valor dependa só de cor ou de tooltip. */
function TableTwin({
  open,
  rows,
  headers,
  sortedColumn,
  caption,
}: {
  open: boolean;
  headers: string[];
  rows: Array<Array<string | number>>;
  /** Índice da coluna que ordena as linhas (serviço ordena desc por contagem). */
  sortedColumn?: number;
  caption: string;
}) {
  if (!open) return null;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-slate-400 border-b border-white/5">
            {headers.map((h, i) => (
              <th
                key={h}
                aria-sort={i === sortedColumn ? 'descending' : undefined}
                className="text-left font-semibold py-1.5 pr-4"
              >
            {headers.map((h) => (
              <th scope="col" key={h} className="text-left font-semibold py-1.5 pr-4">
              <th key={h} scope="col" className="text-left font-semibold py-1.5 pr-4">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-slate-300 [font-variant-numeric:tabular-nums]">
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-white/5">
              {row.map((cell, j) => (
                <td key={j} className="py-1.5 pr-4">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DecisionInstrumentCard({
  title,
  subtitle,
  insight,
  children,
  tableHeaders,
  tableRows,
  tableSortedColumn,
  className,
}: {
  title: string;
  subtitle?: string;
  insight?: string;
  children: React.ReactNode;
  tableHeaders: string[];
  tableRows: Array<Array<string | number>>;
  tableSortedColumn?: number;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card
      padding="sm"
      className={`relative group/dicard bg-[#1C1D24] border-white/5 ${className ?? ''}`}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#8B7DFF]/40 to-transparent opacity-0 group-hover/dicard:opacity-100 transition-opacity duration-700 z-20"
        aria-hidden="true"
      />
      <div className="flex items-start justify-between gap-3 mb-3 relative z-30">
        <div className="flex-1">
          {/* Título no token canônico (text-title-default): o Card aplica o
              próprio fundo (claro e escuro) e o fundo escuro passado via
              className NÃO renderiza (tailwind-merge descarta o conflito) —
              o painel NÃO é escuro fixo no claro, por isso ciano claro fixo
              aqui media 1,29:1 (defeito introduzido por esta frente,
              corrigido no rerun de gates). */}
          <h3 className="text-sm font-bold text-title-default">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-400">{subtitle}</p>}
          {insight && (
            <div className="mt-2 p-2 rounded-lg bg-[#8B7DFF]/5 border border-[#8B7DFF]/10">
              <p className="text-[10px] text-[#8B7DFF] font-medium flex items-center gap-1">
                <Flame className="w-3 h-3" />
                {insight}
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
          title="Ver como tabela"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"
        >
          <Table2 className="w-4 h-4" />
        </button>
      </div>
      {children}
      <TableTwin
        open={showTable}
        headers={tableHeaders}
        rows={tableRows}
        sortedColumn={tableSortedColumn}
      />
      <TableTwin open={showTable} headers={tableHeaders} rows={tableRows} caption={`Dados em tabela: ${title}`} />
      <TableTwin open={showTable} headers={tableHeaders} rows={tableRows} caption={title} />
    </Card>
  );
}

export function Analytics() {
  const reduceMotion = useReducedMotion();
  const [months, setMonths] = useState<number>(6);
  const [data, setData] = useState<AnalyticsDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | undefined>(undefined);

  const load = useCallback(async (period: number) => {
    setLoading(true);
    setError(null);
    try {
      setData(await analyticsApi.dashboard(period));
      setLastUpdated(new Date());
    } catch (err: any) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(months);
  }, [load, months]);

  // Erro com métricas já exibidas degrada para stale (banner + dados),
  // nunca erro em tela cheia por cima do conteúdo válido.
  const uiState = useUIState({
    isLoading: loading && !data,
    isFetching: loading,
    isError: Boolean(error),
    hasData: data !== null,
    isEmpty: data?.isEmpty ?? false,
  });

  const monthlyData = (data?.monthly ?? []).map((p) => ({
    ...p,
    label: formatMonthLabel(p.month),
  }));

  return (
    <div className="flex-1 overflow-y-auto bg-transparent">
      <div className="bh-page bh-page-stack max-w-7xl">
        {/* Cabeçalho + filtro único acima de tudo que ele afeta */}
        <PageHeader
          title="Analytics Avançado"
          subtitle="Instrumentos de decisão para operação comercial"
          icon={<BarChart3 className="h-5 w-5" />}
          actions={
            <>
              {/* Ação principal da vista (uma por vista): exportar o que se vê. */}
              <Button
                variant="default"
                onClick={() => window.print()}
                title="Exportar para PDF"
                className="hidden md:flex gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Exportar PDF</span>
              </Button>
              {/* Toolbar de botões toggle (não campos de formulário) — <fieldset> não traria ganho
                real de acessibilidade aqui, só estilo. */}
              {/* biome-ignore lint/a11y/useSemanticElements: ver comentário acima */}
              <div
                className="flex items-center rounded-xl border border-line overflow-hidden"
                role="group"
                aria-label="Período"
              >
                {PERIOD_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option}
                    onClick={() => setMonths(option)}
                    aria-pressed={months === option}
                    className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                      months === option
                        ? 'bg-brand-active text-on-brand'
                        : 'text-ink-2 hover:text-ink hover:bg-surface-2'
                    }`}
                  >
                    {option}m
                  </button>
                ))}
              </div>
              <Button
                variant="outline"
                onClick={() => void load(months)}
                disabled={loading}
                aria-label="Atualizar métricas"
                title="Atualizar métricas"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </Button>
            </>
          }
        />

        {error && (
          <Card padding="lg" className="text-center">
            <div role="alert">
              <AlertTriangle className="w-8 h-8 mx-auto mb-3 text-amber-400" aria-hidden="true" />
              <p className="text-sm text-ink-2 mb-4">{error}</p>
            </div>
            <Button variant="outline" onClick={() => void load(months)}>
              Tentar novamente
            </Button>
          </Card>
        {uiState.kind === 'error' && (
          <ErrorState
            title="Erro ao carregar métricas"
            message={error ?? undefined}
            onRetry={() => void load(months)}
          />
        )}

        {uiState.kind === 'loading' && (
          <LoadingState variant="skeleton" label="Carregando métricas…" />
        )}

        {(uiState.kind === 'stale' || (uiState.kind === 'empty' && uiState.isStale)) && (
          <StaleDataIndicator
            message="Falha ao atualizar — exibindo as últimas métricas carregadas."
            lastUpdated={lastUpdated}
            onRefresh={() => void load(months)}
            isRefreshing={uiState.isRefreshing}
          />
        )}

        {uiState.kind === 'empty' && !loading && (
          <EmptyState
            title="Ainda não há dados para analisar"
            description="Assim que a operação registrar empresas, leads e atividades, os indicadores aparecem aqui."
            icon={<BarChart3 className="h-5 w-5" />}
          />
        )}

        {data && !data.isEmpty && (
          /* Mantém o render anterior a 60% durante o refetch em vez de piscar esqueleto. */
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 15 }}
            animate={{ opacity: loading ? 0.6 : 1, y: 0 }}
            transition={{ duration: MOTION_DURATION.deliberate, ease: EASE_OUT_EXPO }}
            className="space-y-6"
          >
            {/* Decision Instruments - Top Level KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
              <DecisionInstrument
                label="Leads em aberto"
                value={String(data.overview.totalLeads)}
                hint="Volume atual do pipeline"
              />
              <DecisionInstrument
                label="Taxa de Conversão"
                value={`${data.overview.conversionRate.toFixed(1)}%`}
                hint="Ganhos sobre total criado"
                tone={
                  data.overview.conversionRate >= 20
                    ? 'good'
                    : data.overview.conversionRate < 10
                      ? 'critical'
                      : 'neutral'
                }
                target="≥20%"
              />
              <DecisionInstrument
                label="Ganhos no mês"
                value={String(data.overview.closedThisMonth)}
                tone="good"
                hint="Negócios fechados"
              />
              <DecisionInstrument
                label="Perdidos no mês"
                value={String(data.overview.lostThisMonth)}
                tone={data.overview.lostThisMonth > 0 ? 'critical' : 'neutral'}
                hint="Oportunidades perdidas"
              />
              <DecisionInstrument
                label="Atividades atrasadas"
                value={String(data.overview.overdueActivities)}
                hint={`${data.overview.pendingActivities} pendentes no total`}
                tone={data.overview.overdueActivities > 0 ? 'critical' : 'good'}
              />
              <DecisionInstrument
                label="TMQ (dias)"
                value={data.tmqMetric != null ? data.tmqMetric.toFixed(1) : '—'}
                hint="Tempo médio para qualificar"
                tone={
                  data.tmqMetric != null && data.tmqMetric <= 3
                    ? 'good'
                    : data.tmqMetric != null && data.tmqMetric > 7
                      ? 'critical'
                      : 'neutral'
                }
                target="≤3 dias"
              />
            </div>

            {/* Funil Comercial - Decision Instrument */}
            <DecisionInstrumentCard
              title="Funil Comercial"
              subtitle="Análise de conversão por etapa"
              insight="Identificar gargalos de conversão em cada etapa do processo"
              tableHeaders={['Etapa', 'Leads', 'Conversão da etapa anterior']}
              tableRows={data.funnel.map((s) => [
                s.label,
                s.count,
                s.conversionFromPrevious == null ? '—' : `${s.conversionFromPrevious.toFixed(1)}%`,
              ])}
            >
              <BarChart
                horizontal={true}
                height={260}
                data={{
                  categories: data.funnel.map((s) => s.label),
                  series: [
                    {
                      name: 'Leads',
                      data: data.funnel.map((s) => s.count),
                    },
                  ],
                }}
              />
            </DecisionInstrumentCard>

            {/* Evolução Mensal - Decision Instrument */}
            <DecisionInstrumentCard
              title="Evolução Mensal"
              subtitle="Tendência de criação, fechamento e perda"
              insight="Monitorar consistência de performance ao longo do tempo"
              tableHeaders={['Mês', 'Criados', 'Ganhos', 'Perdidos']}
              tableRows={monthlyData.map((p) => [p.label, p.created, p.won, p.lost])}
            >
              <LineChart
                height={260}
                data={{
                  categories: monthlyData.map((d) => d.label),
                  series: [
                    { name: 'Criados', data: monthlyData.map((d) => d.created) },
                    { name: 'Ganhos', data: monthlyData.map((d) => d.won) },
                    { name: 'Perdidos', data: monthlyData.map((d) => d.lost) },
                  ],
                }}
              />
            </DecisionInstrumentCard>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Decision Instruments - Activity Analysis */}
              <DecisionInstrumentCard
                title="Atividades por Tipo"
                insight="Identificar tipos de atividades mais produtivos"
                tableHeaders={['Tipo', 'Quantidade']}
                tableSortedColumn={1}
                tableRows={data.activitiesByType.map((s) => [s.label, s.count])}
              >
                <BarChart
                  height={220}
                  data={{
                    categories: data.activitiesByType.map((s) => s.label),
                    series: [
                      {
                        name: 'Atividades',
                        data: data.activitiesByType.map((s) => s.count),
                      },
                    ],
                  }}
                />
              </DecisionInstrumentCard>

              <DecisionInstrumentCard
                title="Atividades por Status"
                insight="Monitorar eficiência de execução de atividades"
                tableHeaders={['Status', 'Quantidade']}
                tableSortedColumn={1}
                tableRows={data.activitiesByStatus.map((s) => [s.label, s.count])}
              >
                <BarChart
                  height={220}
                  data={{
                    categories: data.activitiesByStatus.map((s) => s.label),
                    series: [
                      {
                        name: 'Atividades',
                        data: data.activitiesByStatus.map((s) => s.count),
                      },
                    ],
                  }}
                />
              </DecisionInstrumentCard>

              <DecisionInstrumentCard
                title="Ranking por Responsável"
                subtitle="Top 10 por volume de leads"
                insight="Identificar performers e oportunidades de coaching"
                tableHeaders={['Responsável', 'Leads', 'Ganhos']}
                tableSortedColumn={1}
                tableRows={data.byOwner.map((o) => [o.label, o.count, o.won])}
              >
                <BarChart
                  horizontal={true}
                  height={220}
                  data={{
                    categories: data.byOwner.map((s) => s.label),
                    series: [
                      {
                        name: 'Leads',
                        data: data.byOwner.map((s) => s.count),
                      },
                    ],
                  }}
                />
              </DecisionInstrumentCard>

              <DecisionInstrumentCard
                title="Temperatura dos Leads"
                insight="Qualificar leads quentes vs frios para priorização"
                tableHeaders={['Temperatura', 'Leads']}
                tableSortedColumn={1}
                tableRows={data.byTemperature.map((s) => [s.label, s.count])}
              >
                <BarChart
                  height={200}
                  data={{
                    categories: data.byTemperature.map((s) => s.label),
                    series: [
                      {
                        name: 'Leads',
                        data: data.byTemperature.map((s) => s.count),
                      },
                    ],
                  }}
                />
              </DecisionInstrumentCard>

              <DecisionInstrumentCard
                title="Origem dos Leads"
                insight="Avaliar qualidade de canais de aquisição"
                tableHeaders={['Origem', 'Leads']}
                tableSortedColumn={1}
                tableRows={data.bySource.map((s) => [s.label, s.count])}
              >
                <BarChart
                  horizontal={true}
                  height={200}
                  data={{
                    categories: data.bySource.map((s) => s.label),
                    series: [
                      {
                        name: 'Leads',
                        data: data.bySource.map((s) => s.count),
                      },
                    ],
                  }}
                />
              </DecisionInstrumentCard>
            </div>

            {/* ── Decision Instruments de Segunda Camada ── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Heatmap de Ligações — Decision Instrument */}
              <DecisionInstrumentCard
                title="🔥 Mapa de Calor — Melhor Horário para Ligar"
                insight="Otimizar horários de contato para máxima resposta"
                className="lg:col-span-2"
                tableHeaders={['Dia', 'Hora', 'Ligações']}
                tableRows={data.callHeatmap
                  .filter((c) => c.count > 0)
                  .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour)
                  .map((c) => [
                    ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][c.dayOfWeek] ?? '—',
                    `${c.hour}h`,
                    c.count,
                  ])}
              >
                <HeatmapWidget data={data.callHeatmap} />
              </DecisionInstrumentCard>

              {/* TMQ - Decision Instrument */}
              <Card
                padding="sm"
                className="relative overflow-hidden group/tmq bg-[#1C1D24] border-white/5"
              >
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#8B7DFF]/40 to-transparent opacity-0 group-hover/tmq:opacity-100 transition-opacity duration-700 z-20"
                  aria-hidden="true"
                />
                <div className="absolute top-0 right-0 w-12 h-12 bg-[#8B7DFF]/5 rounded-bl-full pointer-events-none" />
                <h3 className="text-sm font-bold text-title-default mb-1">
                  ⏱ Tempo Médio de Qualificação
                </h3>
                <p className="text-[10px] text-slate-400 mb-3">
                  Do lead recebido até a primeira qualificação
                </p>
                <TmqTile value={data.tmqMetric} />
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Performance IA vs Humanos - Decision Instrument */}
              <Card
                padding="sm"
                className="relative overflow-hidden group/perf bg-[#1C1D24] border-white/5"
              >
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#8B7DFF]/40 to-transparent opacity-0 group-hover/perf:opacity-100 transition-opacity duration-700 z-20"
                  aria-hidden="true"
                />
                <div className="absolute top-0 right-0 w-12 h-12 bg-[#8B7DFF]/5 rounded-bl-full pointer-events-none" />
                <h3 className="text-sm font-bold text-title-default mb-1">
                  🤖 Performance: IA vs Humanos
                </h3>
                <p className="text-[10px] text-slate-400 mb-3">
                  Leads qualificados por responsável no período
                </p>
                <AgentPerformanceWidget data={data.performanceReport} />
              </Card>

              {/* Motivos de Perda - Decision Instrument */}
              <Card
                padding="sm"
                className="relative overflow-hidden group/lost bg-[#1C1D24] border-white/5"
              >
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#EF4444]/40 to-transparent opacity-0 group-hover/lost:opacity-100 transition-opacity duration-700 z-20"
                  aria-hidden="true"
                />
                <div className="absolute top-0 right-0 w-12 h-12 bg-[#EF4444]/5 rounded-bl-full pointer-events-none" />
                <h3 className="text-sm font-bold text-title-default mb-1">
                  📉 Principais Motivos de Perda
                </h3>
                <p className="text-[10px] text-slate-400 mb-3">
                  Leads desqualificados/perdidos por motivo
                </p>
                <LostReasonsWidget data={data.lostReasons} />
              </Card>
            </div>

            <CohortAnalysis />
          </motion.div>
        )}
      </div>
    </div>
  );
}
