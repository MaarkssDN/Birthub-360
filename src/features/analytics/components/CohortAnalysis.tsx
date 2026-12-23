import { useCallback, useEffect, useRef, useState } from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StaleDataIndicator,
} from '../../../components/feedback/index.js';
import { useUIState } from '../../../hooks/use-ui-state.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/Card.js';
import { api } from '../../../lib/api.js';
import { toast } from '../../../lib/toast.js';

interface CohortRow {
  month: string;
  total: number;
  won30d: number;
  won60d: number;
}

export function CohortAnalysis() {
  const [cohortData, setCohortData] = useState<CohortRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasLoaded, setHasLoaded] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ cohorts: CohortRow[] }>('/api/analytics/cohort');
      setCohortData(res.cohorts || []);
      setError('');
      setHasLoaded(true);
    } catch (err) {
      console.error(err);
      setError('Erro ao carregar dados de cohort.');
    } finally {
      setLoading(false);
    }
  }, []);

  const load = useCallback(() => {
    const seq = ++requestSeq.current;
    setLoading(true);
    // `api.get` já desembrulha o envelope `{success,data}` do backend — ver `apiFetch` em
    // `src/lib/api.ts`. Antes desta correção o backend devolvia `{success,cohorts}` (sem
    // `data`), então `res.data` aqui sempre resolvia `undefined` e a tela nunca mostrava nada
    // além do estado de erro, mesmo com o número fictício ainda presente no servidor.
    api
      .get<{ cohorts: CohortRow[] }>('/api/analytics/cohort')
      .then((res) => {
        if (seq !== requestSeq.current) return;
        setCohortData(res.cohorts || []);
        setError('');
        setHasLoaded(true);
      })
      .catch((err) => {
        if (seq !== requestSeq.current) return;
        console.error(err);
        // Erro não apaga dado já carregado: com hasLoaded, a tabela
        // continua visível com banner de desatualizado + retry.
        setError('Erro ao carregar dados de cohort.');
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, []);
    void load();
  }, [load]);

  useEffect(() => {
    load();
  }, [load]);

  // `api.get`/`apiFetch` sempre chamam `response.json()` (ver `src/lib/api.ts`) — não servem
  // para baixar um arquivo cru. Mesmo padrão de `fetch` bruto + `Blob` já usado em
  // `commercialIntelligence.api.ts` → `downloadExecutiveExport`.
  const downloadCsv = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/analytics/export/csv', {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!response.ok) throw new Error(`Falha ao exportar CSV (status ${response.status})`);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'relatorio-cohort.csv');
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error('Erro ao baixar CSV:', err);
      toast.error('Não foi possível gerar o CSV. Verifique o servidor.');
    }
  };

  if (loading && !hasLoaded) return <div>Carregando cohort...</div>;
  if (error && !hasLoaded) {
    return (
      <div role="alert" className="mt-6 text-sm text-red-400">
        <p>{error}</p>
        <button
          type="button"
          onClick={load}
          className="mt-2 bg-[#8B7DFF] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#8B7DFF]/90 transition-colors"
        >
          Tentar novamente
        </button>
      </div>
  const uiState = useUIState({
    isLoading: loading && !hasLoaded,
    isFetching: loading,
    isError: Boolean(error),
    hasData: hasLoaded,
    isEmpty: hasLoaded && cohortData.length === 0,
  });

  if (uiState.kind === 'loading') {
    return <LoadingState variant="skeleton" label="Carregando cohort…" className="mt-6" />;
  }
  if (uiState.kind === 'error') {
      <ErrorState
        title="Erro ao carregar dados de cohort"
        message="Não foi possível buscar a conversão por mês de criação."
        onRetry={() => void load()}
        className="mt-6"
      />
    );
  }

  return (
    <Card
      className="mt-6 relative overflow-hidden group/cohort bg-[#1C1D24] border-white/5"
      padding="sm"
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#8B7DFF]/40 to-transparent opacity-0 group-hover/cohort:opacity-100 transition-opacity duration-700 z-20"
        aria-hidden="true"
      />
      <CardHeader className="flex flex-row items-center justify-between relative z-30">
        <CardTitle>Análise de Cohort (Conversão por mês de criação)</CardTitle>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="text-slate-300 px-4 py-2 rounded-xl text-sm font-semibold border border-white/10 hover:bg-white/5 transition-colors disabled:opacity-50"
        >
          {loading ? 'Atualizando…' : 'Atualizar'}
        </button>
        <button
          type="button"
          onClick={downloadCsv}
          className="bg-[#8B7DFF] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#8B7DFF]/90 transition-colors"
        >
          Baixar CSV
        </button>
      </CardHeader>
      <CardContent>
        {error && hasLoaded && (
          <div role="alert" className="mb-3 text-sm text-amber-300">
            {error} Exibindo os dados anteriores.{' '}
            <button type="button" onClick={load} className="underline font-semibold">
              Tentar novamente
            </button>
          </div>
        )}
        {cohortData.length === 0 ? (
          <div className="text-sm text-slate-400 text-center py-4" role="status">
            <p>Nenhum dado de cohort disponível.</p>
            <p className="text-xs mt-1">
              Assim que leads forem criados, a conversão por mês aparece aqui.
            </p>
          </div>
        {uiState.kind === 'stale' && (
          <StaleDataIndicator
            message="Falha ao atualizar — exibindo os últimos dados de cohort carregados."
            onRefresh={() => void load()}
            isRefreshing={uiState.isRefreshing}
          />
          <EmptyState
            title="Nenhum dado de cohort disponível"
            description="Assim que houver leads criados, a conversão por mês aparece aqui."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-white/5">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#15151A]/50 text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Mês</th>
                  <th className="px-4 py-3 font-semibold">Leads Criados</th>
                  <th className="px-4 py-3 font-semibold">Ganhos em 30 dias</th>
                  <th className="px-4 py-3 font-semibold">Ganhos em 60 dias</th>
                </tr>
              </thead>
              <tbody className="text-slate-300">
                {cohortData.map((row) => (
                  <tr key={row.month} className="border-t border-white/5 hover:bg-white/5">
                    <td className="px-4 py-3">{row.month}</td>
                    <td className="px-4 py-3">{row.total}</td>
                    <td className="px-4 py-3">
                      {row.won30d} ({row.total > 0 ? Math.round((row.won30d / row.total) * 100) : 0}
                      %)
                    </td>
                    <td className="px-4 py-3">
                      {row.won60d} ({row.total > 0 ? Math.round((row.won60d / row.total) * 100) : 0}
                      %)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
