import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';

export function SwarmObservability() {
  const [agents, setAgents] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [agentsRes, logsRes] = (await Promise.all([
          api.get('/api/intelligence/observability/agents'),
          api.get('/api/intelligence/observability/logs'),
        ])) as any[];
        setAgents(agentsRes.data?.data || []);
        setLogs(logsRes.data?.data || []);
      } catch (err) {
        console.error('Failed to fetch swarm observability data', err);
        setError('Não foi possível carregar a observabilidade do enxame.');
      }
    };
    fetchData();
  }, []);

  return (
    <div className="p-4 space-y-4">
      <h2 className="text-xl font-bold">Observabilidade do Enxame</h2>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div className="border p-4 rounded">
          <h3 className="font-semibold mb-2">Agentes</h3>
          {agents.length === 0 ? (
            <p className="text-sm opacity-60">Nenhum agente com uso registrado</p>
          ) : (
            <ul className="text-sm space-y-1">
              {agents.map((a) => (
                <li key={a.id}>
                  {a.name} - {a.status === 'WORKING' ? 'ativo nos últimos 5 min' : 'ocioso'} (
                  {a.tokensUsed} tokens)
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border p-4 rounded">
          <h3 className="font-semibold mb-2">Logs recentes</h3>
          {logs.length === 0 ? (
            <p className="text-sm opacity-60">Nenhum log recente</p>
          ) : (
            <ul className="text-sm space-y-1">
              {logs.map((l) => (
                <li key={l.id}>
                  {l.timestamp} - {l.agent}: {l.action}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
