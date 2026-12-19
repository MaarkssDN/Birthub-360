import { BarChart, HeatmapChart } from '../../../components/charts/index.js';
import type {
  AnalyticsDashboard,
  DistributionSlice,
  PerformanceAgentRow,
} from '../analytics.api.js';

// Widgets tipados com os contratos reais de analytics.api.ts (A3, Agente 38).
// Antes as props eram `any` e liam campos inexistentes (`qualified`, `reason`)
// em vez de `leadsQualified`/`label`, renderizando categorias e série vazias.

export function HeatmapWidget({ data }: { data?: AnalyticsDashboard['callHeatmap'] }) {
  if (!data) return null;
  return <HeatmapChart data={data.map((c) => [c.hour, c.dayOfWeek, c.count])} height={260} />;
}

export function AgentPerformanceWidget({ data }: { data?: PerformanceAgentRow[] }) {
  if (!data) return null;
  return (
    <BarChart
      horizontal={true}
      height={220}
      data={{
        categories: data.map((d) => d.agent),
        series: [{ name: 'Leads Qualificados', data: data.map((d) => d.leadsQualified) }],
      }}
    />
  );
}

export function LostReasonsWidget({ data }: { data?: DistributionSlice[] }) {
  if (!data) return null;
  return (
    <BarChart
      horizontal={true}
      height={220}
      data={{
        categories: data.map((d) => d.label),
        series: [{ name: 'Perdidos', data: data.map((d) => d.count) }],
      }}
    />
  );
}

export function TmqTile({ value }: { value?: number | null }) {
  if (value == null) return null;
  return (
    <div className="text-4xl font-black text-slate-200">
      {value.toFixed(1)}{' '}
      <span className="text-lg font-normal text-slate-400">{value === 1 ? 'dia' : 'dias'}</span>
    </div>
  );
}
