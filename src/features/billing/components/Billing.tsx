import { Info, RefreshCw, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '../../../components/feedback/EmptyState.js';
import { ErrorState } from '../../../components/feedback/ErrorState.js';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { StaleDataIndicator } from '../../../components/feedback/StaleDataIndicator.js';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import { PageTitleCard } from '../../../components/ui/PageTitleCard.js';
import { useBrandAccent } from '../../../hooks/useBrandAccent.js';
import { api } from '../../../lib/api.js';
import { INK, SINGLE, tooltipStyle } from '../../../shared/constants/chartPalette.js';
// Títulos âmbar M09 (escopo .m09-surface) — ver settings/components/m09-titles.css.
import '../../../styles/page-accents/m09-titles.css';

interface UsageByModel {
  model: string;
  tokens: number;
  cost: number;
  calls: number;
  avgLatencyMs: number;
}
interface UsageByPrompt {
  promptId: string;
  tokens: number;
  cost: number;
  calls: number;
}
interface UsagePoint {
  day: string;
  tokens: number;
  cost: number;
  calls: number;
}
interface UsageSummary {
  totalTokens: number;
  totalCost: number;
  totalCalls: number;
  avgLatencyMs: number;
  costThisMonth: number;
  byModel: UsageByModel[];
  byPrompt: UsageByPrompt[];
  daily: UsagePoint[];
  unattributedCalls: number;
  isEmpty: boolean;
}

const PERIODS = [7, 30, 90];

const usd = (v: number) => `US$ ${v.toFixed(v < 1 ? 4 : 2)}`;
const compact = (v: number) =>
  v.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card variant="stat" padding="sm">
      <p className="text-[11px] uppercase tracking-wide text-ink-2 font-semibold">{label}</p>
      <p className="text-2xl font-black mt-1 text-ink">{value}</p>
      {hint && <p className="text-[11px] text-ink-2 mt-0.5">{hint}</p>}
    </Card>
  );
}

export function Billing() {
  const accent = useBrandAccent();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async (period: number) => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<UsageSummary>(`/api/usage?days=${period}`));
      setLastUpdatedAt(new Date());
    } catch (err: any) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [load, days]);

  const daily = (data?.daily ?? []).map((p) => ({
    ...p,
    label: `${p.day.slice(8)}/${p.day.slice(5, 7)}`,
  }));

  return (
    <div className="m09-surface flex-1 overflow-y-auto bg-transparent p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <PageTitleCard
          title="Consumo de IA"
          subtitle="Tokens, chamadas e custo estimado por modelo"
          icon={<Wallet className="h-5 w-5" />}
          accent="warning"
          actions={
            <>
              {/* Toolbar de botões toggle (não campos de formulário) — <fieldset> não traria ganho
                real de acessibilidade aqui, só estilo. */}
              {/* biome-ignore lint/a11y/useSemanticElements: ver comentário acima */}
              <div
                className="flex items-center rounded-xl border border-line overflow-hidden"
                role="group"
                aria-label="Período"
              >
                {PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setDays(p)}
                    aria-pressed={days === p}
                    className={`px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset ${
                      days === p
                        ? `${accent.bg} text-on-brand`
                        : 'text-ink-2 hover:text-ink hover:bg-surface-2'
                    }`}
                  >
                    {p}d
                  </button>
                ))}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => void load(days)}
                disabled={loading}
                aria-busy={loading || undefined}
                aria-label="Recarregar"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </Button>
            </>
          }
        />

        {/* O produto não tem plano, assinatura nem provedor de pagamento; dizer "faturamento"
                    aqui seria inventar. O que existe de real é o custo estimado das chamadas de IA. */}
        <div className="flex items-start gap-2 text-xs text-info-active dark:text-info bg-info/10 border border-info/20 rounded-xl px-4 py-3">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            Esta tela mostra <strong>consumo</strong>, não cobrança. O custo é estimado a partir da
            tabela de preços por milhão de tokens usada no gateway de IA — não vem de fatura do
            provedor. Não há plano nem assinatura configurados no sistema.
          </p>
        </div>

        {/* Estados canônicos (components/feedback): erro sem dados é alert com
            retry; erro COM dados anteriores é stale (dado visível + aviso). */}
        {loading && !data && !error && (
          <Card padding="lg">
            <LoadingState variant="skeleton" label="Carregando consumo…" />
          </Card>
        )}

        {error && !data && (
          <ErrorState
            title="Não foi possível carregar o consumo"
            message={error}
            onRetry={() => void load(days)}
          />
        )}

        {error && data && (
          <StaleDataIndicator
            message={`Não foi possível atualizar — exibindo os dados anteriores. ${error}`}
            lastUpdated={lastUpdatedAt ?? undefined}
            onRefresh={() => void load(days)}
            isRefreshing={loading}
          />
        )}

        {data?.isEmpty && !loading && !error && (
          <EmptyState
            icon={<Wallet className="h-5 w-5" strokeWidth={1.5} />}
            title="Nenhuma chamada de IA no período"
            description="Use o Hub de IA, o Chatbook ou a Base de Conhecimento e o consumo aparece aqui."
          />
        )}

        {data && !data.isEmpty && (
          <div
            className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}
            aria-busy={loading || undefined}
          >
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <StatTile
                label="Custo estimado"
                value={usd(data.totalCost)}
                hint={`nos últimos ${days} dias`}
              />
              <StatTile label="No mês corrente" value={usd(data.costThisMonth)} />
              <StatTile
                label="Tokens"
                value={compact(data.totalTokens)}
                hint={`${compact(data.totalCalls)} chamadas`}
              />
              <StatTile label="Latência média" value={`${data.avgLatencyMs} ms`} />
            </div>

            {/* BILLING-004 (onda 5, auditoria de débito técnico): existia aqui um card "Cota
                Mensal de Tokens" com um limite hardcoded de 5.000.000 tokens/mês rotulado como
                "contratual" — não vinha de nenhum plano/contrato real (o próprio banner logo
                acima já afirma "Não há plano nem assinatura configurados no sistema"). Removido
                em vez de mantido com um número inventado; volta quando existir uma fonte real de
                limite de plano para ligar aqui. */}

            {data.unattributedCalls > 0 && (
              <p className="text-[11px] text-ink-2">
                {data.unattributedCalls} chamada(s) no período sem organização atribuída (execuções
                fora de requisição ou anteriores ao registro de tenant) não entram nos números
                acima.
              </p>
            )}

            <Card padding="sm">
              <h3 className="text-sm font-bold text-title-amber mb-3">Custo por dia</h3>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={daily} margin={{ left: 8, right: 8, top: 4, bottom: 4 }}>
                  <CartesianGrid stroke={INK.grid} vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke={INK.axis}
                    tick={{ fill: INK.muted, fontSize: 11 }}
                    interval="preserveStartEnd"
                  />
                  <YAxis stroke={INK.axis} tick={{ fill: INK.muted, fontSize: 11 }} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    formatter={((v: number) => [usd(v), 'Custo']) as never}
                  />
                  <Bar dataKey="cost" name="Custo" fill={SINGLE} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card padding="sm">
              <h3 className="text-sm font-bold text-title-amber mb-3">Por modelo</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-ink-2 border-b border-line">
                      <th className="text-left font-semibold py-2 pr-4">Modelo</th>
                      <th className="text-right font-semibold py-2 pr-4">Chamadas</th>
                      <th className="text-right font-semibold py-2 pr-4">Tokens</th>
                      <th className="text-right font-semibold py-2 pr-4">Latência média</th>
                      <th className="text-right font-semibold py-2">Custo estimado</th>
                    </tr>
                  </thead>
                  <tbody className="text-ink-2 [font-variant-numeric:tabular-nums]">
                    {data.byModel.map((m) => (
                      <tr key={m.model} className="border-b border-line">
                        <td className="py-2 pr-4 text-ink font-medium">{m.model}</td>
                        <td className="py-2 pr-4 text-right">{m.calls.toLocaleString('pt-BR')}</td>
                        <td className="py-2 pr-4 text-right">{m.tokens.toLocaleString('pt-BR')}</td>
                        <td className="py-2 pr-4 text-right">{m.avgLatencyMs} ms</td>
                        <td className="py-2 text-right">{usd(m.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* `AILog.promptId` já era gravado em toda chamada real (ver prompt-registry.ts), mas
                o custo nunca era quebrado por essa dimensão — só por modelo, escondendo qual
                funcionalidade do produto gastou o quê (achado do Piloto 022). */}
            {data.byPrompt && data.byPrompt.length > 0 && (
              <Card padding="sm">
                <h3 className="text-sm font-bold text-title-amber mb-3">
                  Por funcionalidade (prompt)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-ink-2 border-b border-line">
                        <th className="text-left font-semibold py-2 pr-4">Funcionalidade</th>
                        <th className="text-right font-semibold py-2 pr-4">Chamadas</th>
                        <th className="text-right font-semibold py-2 pr-4">Tokens</th>
                        <th className="text-right font-semibold py-2">Custo estimado</th>
                      </tr>
                    </thead>
                    <tbody className="text-ink-2 [font-variant-numeric:tabular-nums]">
                      {data.byPrompt.map((p) => (
                        <tr key={p.promptId} className="border-b border-line">
                          <td className="py-2 pr-4 text-ink font-medium">{p.promptId}</td>
                          <td className="py-2 pr-4 text-right">
                            {p.calls.toLocaleString('pt-BR')}
                          </td>
                          <td className="py-2 pr-4 text-right">
                            {p.tokens.toLocaleString('pt-BR')}
                          </td>
                          <td className="py-2 text-right">{usd(p.cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
