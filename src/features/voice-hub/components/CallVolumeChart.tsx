import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { INK, SINGLE, tooltipStyle } from '../../../shared/constants/chartPalette.js';
import type { DailyCallPoint } from '../api/voiceHub.api.js';

interface CallVolumeChartProps {
  series: DailyCallPoint[];
  loading?: boolean;
  error?: string | null;
}

function formatDayLabel(dateKey: string): string {
  const [, month, day] = dateKey.split('-');
  return day && month ? `${day}/${month}` : dateKey;
}

/**
 * Volume diário de chamadas registradas (VoiceCallLog) do tenant — dado real
 * de GET /api/integrations/birth-voice/calls/daily (Rota A, Agente 38).
 * Substitui o antigo D3Chart, que gerava série sintética embutida e importava
 * `d3` sem dependência declarada. Sem dado real, mostra estado vazio/erro —
 * nunca número inventado (AGENTS.md §14).
 */
export function CallVolumeChart({ series, loading = false, error = null }: CallVolumeChartProps) {
  const chartData = useMemo(
    () => series.map((point) => ({ label: formatDayLabel(point.date), calls: point.calls })),
    [series],
  );
  const total = useMemo(() => series.reduce((sum, point) => sum + point.calls, 0), [series]);

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-400">
        Carregando volume de chamadas…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-48 items-center justify-center px-4 text-center text-sm text-red-600">
        Não foi possível carregar o volume de chamadas. {error}
      </div>
    );
  }

  if (total === 0) {
    return (
      <div className="flex h-48 flex-col items-center justify-center px-4 text-center">
        <p className="text-sm font-semibold text-slate-600">
          Nenhuma chamada registrada no período.
        </p>
        <p className="mt-1 text-sm text-slate-400">
          Quando houver chamadas de voz IA registradas, o volume diário aparece aqui.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-xs text-slate-500">
        {total} {total === 1 ? 'chamada registrada' : 'chamadas registradas'} no período
      </p>
      <div role="img" aria-label={`Volume diário de chamadas: ${total} no período`}>
        <ResponsiveContainer width="100%" height={192}>
          <AreaChart data={chartData} margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="label" stroke={INK.axis} tick={{ fill: INK.muted, fontSize: 11 }} />
            <YAxis
              stroke={INK.axis}
              tick={{ fill: INK.muted, fontSize: 11 }}
              allowDecimals={false}
              width={40}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              cursor={{ stroke: INK.axis }}
              formatter={(value) => [
                typeof value === 'number' ? value : value,
                'Chamadas registradas',
              ]}
            />
            <Area
              type="monotone"
              dataKey="calls"
              name="Chamadas registradas"
              stroke={SINGLE}
              strokeWidth={2}
              fill={SINGLE}
              fillOpacity={0.15}
              dot={{ r: 3 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
