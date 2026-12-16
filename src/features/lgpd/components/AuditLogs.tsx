import { Clock, Filter, HardDrive, RefreshCw, Shield, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '../../../components/feedback/EmptyState.js';
import { ErrorState } from '../../../components/feedback/ErrorState.js';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { StaleDataIndicator } from '../../../components/feedback/StaleDataIndicator.js';
import { Badge } from '../../../components/ui/Badge.js';
import { Button } from '../../../components/ui/Button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/Card.js';
import { api } from '../../../lib/api.js';

interface AuditLogItem {
  id: string;
  action: string;
  entity: string;
  entityId?: string | null;
  actorId?: string | null;
  ipAddress?: string | null;
  details?: string | null;
  timestamp: string;
}

export function AuditLogs() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterAction, setFilterAction] = useState<string>('ALL');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Backend corrigido no Piloto 025 pra devolver `{ success, data: { logs } }` (o envelope
      // padrão do resto da API) em vez de `{ success, logs }` na raiz — `api.get` sempre
      // desembrulha `data.data`, então antes disso `res.logs` era sempre `undefined` e a aba
      // inteira nunca mostrava nenhum registro, pra nenhum usuário.
      const res = await api.get<{ logs: AuditLogItem[] }>('/api/lgpd/audit-logs');
      setLogs(res.logs || []);
      setHasLoaded(true);
      setLastUpdatedAt(new Date());
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar logs de auditoria.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const getActionBadgeVariant = (action: string) => {
    if (action.includes('DELETE') || action.includes('ANONYMIZE') || action.includes('ERASE'))
      return 'danger';
    if (action.includes('CREATE') || action.includes('CONNECTED')) return 'success';
    if (action.includes('UPDATE') || action.includes('CHANGE')) return 'warning';
    return 'outline';
  };

  const filteredLogs = logs.filter((log) => {
    if (filterAction === 'ALL') return true;
    return log.action === filterAction;
  });

  const uniqueActions = Array.from(new Set(logs.map((l) => l.action)));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-title-amber">
              <Shield className="w-5 h-5 text-brand" aria-hidden="true" />
              Auditoria & Governança LGPD
            </CardTitle>
            <CardDescription>
              Registro imutável de eventos sensíveis, acessos e operações no tenant
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadLogs()}
              disabled={loading}
              aria-busy={loading || undefined}
            >
              <RefreshCw
                className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Atualizar
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {/* Estados canônicos: erro sem carga anterior é alert com retry (nunca
              "nenhum registro"); erro com registros exibidos é stale. */}
          {error && !hasLoaded && (
            <div className="mb-4">
              <ErrorState
                title="Não foi possível carregar a trilha de auditoria"
                message={error}
                onRetry={() => void loadLogs()}
              />
            </div>
          )}
          {error && hasLoaded && (
            <div className="mb-4">
              <StaleDataIndicator
                message={`Não foi possível atualizar — exibindo os registros anteriores. ${error}`}
                lastUpdated={lastUpdatedAt ?? undefined}
                onRefresh={() => void loadLogs()}
                isRefreshing={loading}
              />
            </div>
          )}

          <div className="flex items-center gap-2 mb-4">
            <Filter className="w-4 h-4 text-ink-2" aria-hidden="true" />
            <label htmlFor="audit-filter-action" className="text-xs text-ink-2 font-medium">
              Filtrar ação:
            </label>
            <select
              id="audit-filter-action"
              value={filterAction}
              onChange={(e) => setFilterAction(e.target.value)}
              className="bg-surface-2 border border-line rounded-lg px-2.5 py-1 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <option value="ALL">Todas as ações ({logs.length})</option>
              {uniqueActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          {loading && !hasLoaded && !error ? (
            <LoadingState variant="skeleton" label="Carregando trilha de auditoria…" />
          ) : hasLoaded && filteredLogs.length === 0 ? (
            <EmptyState
              icon={<Shield className="h-5 w-5" strokeWidth={1.5} />}
              title="Nenhum registro de auditoria encontrado."
              description={
                filterAction === 'ALL'
                  ? 'Eventos sensíveis e acessos do tenant aparecerão aqui.'
                  : 'Nenhum registro para a ação selecionada no filtro.'
              }
            />
          ) : !hasLoaded ? null : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-ink-2">
                    <th className="py-2.5 px-3 font-semibold">Data / Hora</th>
                    <th className="py-2.5 px-3 font-semibold">Ação</th>
                    <th className="py-2.5 px-3 font-semibold">Entidade</th>
                    <th className="py-2.5 px-3 font-semibold">Ator / Usuário</th>
                    <th className="py-2.5 px-3 font-semibold">IP / Detalhes</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((item) => (
                    <tr
                      key={item.id}
                      className="border-b border-line/50 hover:bg-surface-2/40 transition-colors"
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap text-ink-2">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-ink-2/60" aria-hidden="true" />
                          {new Date(item.timestamp).toLocaleString('pt-BR')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant={getActionBadgeVariant(item.action)}>{item.action}</Badge>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-ink">
                        <div className="flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 text-brand/70" aria-hidden="true" />
                          <span>{item.entity}</span>
                          {item.entityId && (
                            <span className="text-[10px] text-ink-2 font-mono bg-surface-2 px-1.5 py-0.5 rounded">
                              {item.entityId.slice(0, 8)}...
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-ink-2">
                        <div className="flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-ink-2/60" aria-hidden="true" />
                          <span>{item.actorId ? item.actorId.slice(0, 8) : 'Sistema / Job'}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-ink-2 font-mono text-[11px] max-w-xs truncate">
                        {item.ipAddress || item.details || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
