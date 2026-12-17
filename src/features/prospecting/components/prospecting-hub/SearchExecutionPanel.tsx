import { useState } from 'react';
import { api } from '../../../../lib/api.js';

interface Execution {
  id: string;
  status: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  totalResults: number;
  costUsd?: number;
  providersCalled?: Array<{
    provider: string;
    resultCount: number;
    status: string;
    costUsd: number;
  }>;
}

// RES-004: nome/estado amigáveis, nunca chave técnica de provedor/status.
const STATUS_LABEL: Record<string, string> = {
  completed: 'concluída',
  complete: 'concluída',
  success: 'concluída',
  succeeded: 'concluída',
  partial: 'parcial',
  running: 'em execução',
  pending: 'pendente',
  queued: 'na fila',
  failed: 'falhou',
  error: 'erro',
  cancelled: 'cancelada',
  canceled: 'cancelada',
  not_validated: 'não validado',
  validated: 'validado',
  unavailable: 'indisponível',
};

export function providerLabel(provider: string): string {
  const known: Record<string, string> = {
    googlePlaces: 'Google Places',
    google_places: 'Google Places',
    apollo: 'Apollo',
    hunter: 'Hunter',
    clearbit: 'Clearbit',
    lusha: 'Lusha',
    zoominfo: 'ZoomInfo',
  };
  if (known[provider]) return known[provider];
  const words = provider
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Provedor';
}

function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status.replace(/[-_]+/g, ' ');
}

export function SearchExecutionPanel({ searchId }: { searchId: string }) {
  const [execution, setExecution] = useState<Execution | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setExecution(
        await api.get<Execution>(`/api/prospecting/searches/${encodeURIComponent(searchId)}`),
      );
    } catch (failure: unknown) {
      setError(
        failure instanceof Error ? failure.message : 'Não foi possível carregar a execução.',
      );
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="text-xs space-y-2">
      <button type="button" onClick={load} disabled={loading} className="py-2 underline text-ink">
        {loading ? 'Carregando histórico...' : 'Consultar histórico e custo desta execução'}
      </button>
      {error && (
        <p role="alert" className="text-warning-active dark:text-warning">
          {error}
        </p>
      )}
      {execution && (
        <div className="space-y-1">
          <p>
            Status registrado: {statusLabel(execution.status)} · Resultados:{' '}
            {execution.totalResults}
          </p>
          <p>
            Início: {new Date(execution.startedAt).toLocaleString('pt-BR')} · Duração:{' '}
            {execution.durationMs === undefined ? 'Não informada' : `${execution.durationMs} ms`}
          </p>
          <p>
            Custo estimado registrado (USD): {execution.costUsd ?? 'Não informado'} — pode não
            incluir todos os custos cobrados pelo fornecedor.
          </p>
          {(execution.providersCalled ?? []).map((call) => (
            <p key={`${call.provider}-${call.status}-${call.resultCount}-${call.costUsd}`}>
              {providerLabel(call.provider)}: {statusLabel(call.status)} · {call.resultCount}{' '}
              resultados · estimativa USD {call.costUsd}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
