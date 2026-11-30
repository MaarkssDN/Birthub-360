import type React from 'react';
import { BarChart3, PieChart, Activity, Users, FlaskConical } from 'lucide-react';
import LineChart from '../../components/D3Chart.js';

// This page has no real backend aggregation wired yet (no endpoint rolls up CallLog/Metric rows
// into call volume, conversion funnel or per-agent cost/CSAT). AGENTS.md §14 is explicit that a
// dashboard must never fabricate a metric to fill space — "se o dado real ainda não existe,
// mostre estado vazio, nunca número inventado" — so the illustrative numbers below are gated
// behind an explicit dev-only flag and always carry a visible "dados de exemplo" label, instead
// of rendering unlabeled in production as if they were real. Enable with
// VITE_SHOW_DEMO_ANALYTICS=true locally, or by running a dev build (import.meta.env.DEV).
const SHOW_DEMO_DATA = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEMO_ANALYTICS === 'true';

export default function AnalyticsPage() {
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-ink-2">Analytics & Performance</h1>
        {SHOW_DEMO_DATA && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider bg-warning/15 text-warning-active border border-warning/30">
            <FlaskConical className="h-3 w-3" /> Dados de exemplo — sem integração real ainda
          </span>
        )}
      </div>

      {!SHOW_DEMO_DATA ? (
        <div className="bg-surface p-10 rounded-xl border border-line-strong shadow-sm text-center text-ink-2">
          <BarChart3 className="h-10 w-10 mx-auto mb-3 opacity-40" />
          <p className="font-semibold text-ink-2">Nenhum dado de analytics disponível ainda.</p>
          <p className="text-sm mt-1">
            A agregação de chamadas, conversão e custo por agente ainda não está conectada a dados
            reais.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-4 mb-8">
            <StatCard icon={BarChart3} label="Total de Chamadas" value="1,240" color="blue" />
            <StatCard icon={PieChart} label="Taxa de Conversão" value="18.5%" color="green" />
            <StatCard icon={Activity} label="Custo Médio / Lead" value="R$ 4,20" color="orange" />
            <StatCard icon={Users} label="Satisfação (CSAT)" value="4.8/5" color="purple" />
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8">
            <div className="bg-surface p-6 rounded-xl border border-line-strong shadow-sm min-h-[300px]">
              <h3 className="font-bold text-ink-2 mb-4">
                Volume de Chamadas (Últimos 30 dias)
              </h3>
              <div className="flex flex-col flex-1 h-full max-h-48">
                <LineChart />
              </div>
            </div>

            <div className="bg-surface p-6 rounded-xl border border-line-strong shadow-sm min-h-[300px]">
              <h3 className="font-bold text-ink-2 mb-4">Funil de Conversão</h3>
              <div className="space-y-4">
                <FunnelBar label="Tentativas" value="100%" color="bg-surface-subtle" />
                <FunnelBar label="Atendidas" value="65%" color="bg-brand" />
                <FunnelBar label="Conversa Útil (>30s)" value="42%" color="bg-brand" />
                <FunnelBar label="Conversão / Objetivo" value="18%" color="bg-ok-solid" />
              </div>
            </div>
          </div>

          <h3 className="font-bold text-ink-2 mb-4">Performance por Agente</h3>
          <div className="bg-surface rounded-xl border border-line-strong overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-subtle text-ink-2 font-medium">
                <tr>
                  <th className="p-3">Agente</th>
                  <th className="p-3">Chamadas</th>
                  <th className="p-3">Minutos</th>
                  <th className="p-3">Custo</th>
                  <th className="p-3">Score (IA)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <td className="p-3 font-medium">Catarina (Vendas)</td>
                  <td className="p-3">842</td>
                  <td className="p-3">1,240 min</td>
                  <td className="p-3 text-ink-2">R$ 320,00</td>
                  <td className="p-3">
                    <span className="text-ok-active font-bold">9.2</span>
                  </td>
                </tr>
                <tr>
                  <td className="p-3 font-medium">Suporte N1</td>
                  <td className="p-3">398</td>
                  <td className="p-3">890 min</td>
                  <td className="p-3 text-ink-2">R$ 180,00</td>
                  <td className="p-3">
                    <span className="text-warning-active font-bold">8.5</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

interface StatCardProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  color: string;
}

function StatCard({ icon: Icon, label, value, color }: StatCardProps) {
  const colors: Record<string, string> = {
    blue: 'bg-brand/15 text-brand-ink dark:text-brand',
    green: 'bg-ok/15 text-ok-active',
    orange: 'bg-warning/15 text-warning-active',
    purple: 'bg-iris/15 text-iris-active',
  };
  return (
    <div className="bg-surface p-4 rounded-xl border border-line-strong shadow-sm flex items-center gap-4">
      <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${colors[color]}`}>
        <Icon className="h-6 w-6" />
      </div>
      <div>
        <div className="text-xs text-ink-2 font-medium uppercase tracking-wide">{label}</div>
        <div className="text-xl font-bold text-ink-2">{value}</div>
      </div>
    </div>
  );
}

interface FunnelBarProps {
  label: string;
  value: string;
  color: string;
}

function FunnelBar({ label, value, color }: FunnelBarProps) {
  return (
    <div>
      <div className="flex justify-between text-xs text-ink-2 mb-1">
        <span>{label}</span>
        <span className="font-bold">{value}</span>
      </div>
      <div className="w-full bg-surface-subtle rounded-full h-3">
        <div className={`h-3 rounded-full ${color}`} style={{ width: value }}></div>
      </div>
    </div>
  );
}
