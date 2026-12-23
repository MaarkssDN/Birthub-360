import type React from 'react';
import { useEffect, useState } from 'react';
import { BarChart3, PieChart, Activity, Users, FlaskConical } from 'lucide-react';
import { voiceHubApi, type DailyCallPoint } from '../../api/voiceHub.api.js';
import { CallVolumeChart } from '../../components/CallVolumeChart.js';

// Volume de chamadas é dado real: GET /api/integrations/birth-voice/calls/daily
// (VoiceCallLog do tenant, ADMIN/GESTOR, America/Sao_Paulo) — Rota A, Agente 38.
// Conversão, custo/CSAT, funil e performance por agente ainda não têm agregação
// real nem definição de KPI aprovada, então seguem apenas como demonstração
// rotulada, e só em desenvolvimento com ativação explícita
// (VITE_SHOW_DEMO_ANALYTICS=true num build DEV). Em produção, sem dado real,
// a página mostra estado vazio — nunca número inventado (AGENTS.md §14).
const SHOW_DEMO_DATA = import.meta.env.DEV && import.meta.env.VITE_SHOW_DEMO_ANALYTICS === 'true';

export default function AnalyticsPage() {
  const [series, setSeries] = useState<DailyCallPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    voiceHubApi
      .getDailyCalls(30)
      .then((report) => {
        if (!cancelled) setSeries(report.series);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro inesperado ao buscar os dados.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Analytics & Performance</h1>
        {SHOW_DEMO_DATA && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
            <FlaskConical className="h-3 w-3" /> Dados de exemplo — conversão/custo ainda sem
            integração real
          </span>
        )}
      </div>

      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm min-h-[300px] mb-8">
        <h3 className="font-bold text-slate-800 mb-4">
          Volume de Chamadas Registradas (Últimos 30 dias)
        </h3>
        <CallVolumeChart series={series} loading={loading} error={error} />
      </div>

      {SHOW_DEMO_DATA && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <StatCard icon={BarChart3} label="Total de Chamadas" value="1,240" color="blue" />
            <StatCard icon={PieChart} label="Taxa de Conversão" value="18.5%" color="green" />
            <StatCard icon={Activity} label="Custo Médio / Lead" value="R$ 4,20" color="orange" />
            <StatCard icon={Users} label="Satisfação (CSAT)" value="4.8/5" color="purple" />
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8">
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm min-h-[300px]">
              <h3 className="font-bold text-slate-800 mb-4">Funil de Conversão</h3>
              <div className="space-y-4">
                <FunnelBar label="Tentativas" value="100%" color="bg-slate-200" />
                <FunnelBar label="Atendidas" value="65%" color="bg-brand" />
                <FunnelBar label="Conversa Útil (>30s)" value="42%" color="bg-brand" />
                <FunnelBar label="Conversão / Objetivo" value="18%" color="bg-green-500" />
              </div>
            </div>
          </div>

          <h3 className="font-bold text-slate-800 mb-4">Performance por Agente</h3>
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm text-left">
              <caption className="sr-only">Performance por agente</caption>
              <thead className="bg-slate-50 text-slate-500 font-medium">
                <tr>
                  <th scope="col" className="p-3">
                    Agente
                  </th>
                  <th scope="col" className="p-3">
                    Chamadas
                  </th>
                  <th scope="col" className="p-3">
                    Minutos
                  </th>
                  <th scope="col" className="p-3">
                    Custo
                  </th>
                  <th scope="col" className="p-3">
                    Score (IA)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="p-3 font-medium">Catarina (Vendas)</td>
                  <td className="p-3">842</td>
                  <td className="p-3">1,240 min</td>
                  <td className="p-3 text-slate-500">R$ 320,00</td>
                  <td className="p-3">
                    <span className="text-green-600 font-bold">9.2</span>
                  </td>
                </tr>
                <tr>
                  <td className="p-3 font-medium">Suporte N1</td>
                  <td className="p-3">398</td>
                  <td className="p-3">890 min</td>
                  <td className="p-3 text-slate-500">R$ 180,00</td>
                  <td className="p-3">
                    <span className="text-yellow-600 font-bold">8.5</span>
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
    blue: 'bg-blue-50 text-brand-ink dark:text-brand',
    green: 'bg-green-50 text-green-600',
    orange: 'bg-orange-50 text-orange-600',
    purple: 'bg-purple-50 text-purple-600',
  };
  return (
    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center gap-4">
      <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${colors[color]}`}>
        <Icon className="h-6 w-6" />
      </div>
      <div>
        <div className="text-xs text-slate-500 font-medium uppercase tracking-wide">{label}</div>
        <div className="text-xl font-bold text-slate-900">{value}</div>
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
      <div className="flex justify-between text-xs text-slate-600 mb-1">
        <span>{label}</span>
        <span className="font-bold">{value}</span>
      </div>
      <div className="w-full bg-slate-50 rounded-full h-3">
        <div className={`h-3 rounded-full ${color}`} style={{ width: value }}></div>
      </div>
    </div>
  );
}
