import type React from 'react';
import { useEffect, useState } from 'react';
import { Activity, Server, Users, RefreshCw } from 'lucide-react';
import { logger } from '../../../../lib/logger.js';

type Session = {
  id: string;
  summary: string;
  agent: string;
  status: string;
};

interface CallLogEntry {
  id?: string;
  contactName?: string;
  duration?: string;
  agent?: string;
  status?: string;
}

interface AgentSummary {
  id: string;
}

export default function AdminPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [agentCount, setAgentCount] = useState<number | null>(null);
  const [agentCountError, setAgentCountError] = useState(false);

  const loadSessions = () => {
    setLoading(true);
    fetch('/api/call-logs')
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error('Failed to fetch');
      })
      .then((data) => {
        const logs: CallLogEntry[] = Array.isArray(data.callLogs) ? data.callLogs : [];
        const mapped: Session[] = logs.map((log, i) => ({
          id: log.id || `sess_${100 + i}`,
          summary: `Chamada realizada com ${log.contactName || 'contato não identificado'}. Duração: ${log.duration || '00:00'}.`,
          agent: log.agent || 'Agente não identificado',
          status: log.status === 'Concluído' ? 'completed' : 'qualified',
        }));
        setSessions(mapped);
        setError(false);
        setLoading(false);
      })
      .catch((err) => {
        logger.error({ err }, 'Failed to load call logs for admin dashboard');
        setError(true);
        setSessions([]);
        setLoading(false);
      });
  };

  const loadAgentCount = () => {
    fetch('/api/agents')
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error('Failed to fetch');
      })
      .then((data) => {
        const agents: AgentSummary[] = Array.isArray(data.agents) ? data.agents : [];
        setAgentCount(agents.length);
        setAgentCountError(false);
      })
      .catch((err) => {
        logger.error({ err }, 'Failed to load agent count for admin dashboard');
        setAgentCountError(true);
      });
  };

  useEffect(() => {
    loadSessions();
    loadAgentCount();
  }, [loadSessions, loadAgentCount]);

  return (
    <div className="space-y-8">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-ink-2">Dashboard Administrativo</h1>
          <p className="text-ink-2">
            Monitoramento de sessões e infraestrutura desta organização
          </p>
        </div>
        {error && (
          <div className="px-3 py-1 bg-warning/15 text-warning-active rounded-full text-xs font-medium border border-warning/30">
            Não foi possível carregar dados do servidor
          </div>
        )}
      </div>

      {/* Stats Row — real counts, not fixed placeholders */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <StatCard
          icon={Activity}
          label="Sessões Registradas"
          value={loading ? '…' : error ? '—' : String(sessions.length)}
          color="blue"
        />
        <StatCard
          icon={Server}
          label="Status da API"
          value={error ? 'Offline' : 'Online'}
          color={error ? 'red' : 'green'}
        />
        <StatCard
          icon={Users}
          label="Total de Agentes"
          value={agentCount === null ? (agentCountError ? '—' : '…') : String(agentCount)}
          color="purple"
        />
      </div>

      {/* Sessions List */}
      <div className="bg-surface rounded-xl shadow-sm border border-line-strong overflow-hidden">
        <div className="p-4 border-b border-line-strong bg-surface-subtle flex justify-between items-center">
          <h2 className="font-bold text-ink-2">Sessões Recentes</h2>
          <button
            type="button"
            onClick={loadSessions}
            className="text-sm text-brand hover:text-brand-700 font-medium flex items-center gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Atualizar
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-ink-2">Carregando...</div>
        ) : error ? (
          <div className="p-8 text-center text-ink-2">
            Não foi possível carregar as sessões.{' '}
            <button
              type="button"
              onClick={loadSessions}
              className="text-brand font-semibold hover:underline"
            >
              Tentar novamente
            </button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-8 text-center text-ink-2">Nenhuma sessão registrada ainda.</div>
        ) : (
          <div className="divide-y divide-line">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-4 hover:bg-surface-subtle transition-colors flex items-center justify-between"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <span className="font-mono text-xs text-ink-2 bg-surface-subtle px-2 py-0.5 rounded">
                      {s.id}
                    </span>
                    <span className="text-sm font-bold text-ink-2">{s.agent}</span>
                    <StatusBadge status={s.status} />
                  </div>
                  <p className="text-sm text-ink-2">{s.summary}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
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
    red: 'bg-critical/15 text-critical-active',
    purple: 'bg-iris/15 text-iris-active',
    orange: 'bg-warning/15 text-warning-active',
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

function StatusBadge({ status }: { status: string }) {
  if (status === 'completed')
    return (
      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-ok/15 text-ok-active">
        Concluído
      </span>
    );
  if (status === 'qualified')
    return (
      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-brand text-brand-ink dark:text-brand">
        Qualificado
      </span>
    );
  return (
    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-surface-subtle text-ink-2">
      {status}
    </span>
  );
}
