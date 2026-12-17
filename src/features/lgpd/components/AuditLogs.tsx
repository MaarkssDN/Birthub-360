import { AlertTriangle, Clock, Filter, HardDrive, RefreshCw, Shield, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
  actorName?: string | null;
  ipAddress?: string | null;
  details?: string | null;
  timestamp: string;
}

// RES-004: ação/entidade em pt-BR, nunca o enum técnico cru.
const ACTION_LABEL: Record<string, string> = {
  DELETE: 'Exclusão',
  EXPORT: 'Exportação',
  UPDATE: 'Atualização',
  CREATE: 'Criação',
  LOGIN: 'Acesso',
  ANONYMIZE: 'Anonimização',
  ERASE: 'Expurgo',
  CONNECTED: 'Conexão',
  CHANGE: 'Alteração',
};
const ENTITY_LABEL: Record<string, string> = {
  LGPD_TITULAR: 'Titular (LGPD)',
  LGPD_OPTOUT: 'Opt-out (LGPD)',
  DataSubjectRequest: 'Solicitação do titular',
  User: 'Usuário',
  Contact: 'Contato',
  Lead: 'Lead',
  Organization: 'Organização',
};
function humanize(value: string): string {
  const words = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

export function AuditLogs() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterAction, setFilterAction] = useState<string>('ALL');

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
              <Shield className="w-5 h-5 text-brand" />
              Auditoria & Governança LGPD
            </CardTitle>
            <CardDescription>
              Registro imutável de eventos sensíveis, acessos e operações no tenant
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadLogs()} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="p-3 bg-danger/10 border border-danger/30 text-danger-active dark:text-danger rounded-xl text-xs flex items-center gap-2 mb-4">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 mb-4">
            <Filter className="w-4 h-4 text-ink-2" />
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

          {loading && logs.length === 0 ? (
            <div className="text-center py-8 text-xs text-ink-2">
              Carregando trilha de auditoria...
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="text-center py-8 text-xs text-ink-2 border border-dashed border-line rounded-xl">
              Nenhum registro de auditoria encontrado.
            </div>
          ) : (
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
                          <Clock className="w-3.5 h-3.5 text-ink-2/60" />
                          {new Date(item.timestamp).toLocaleString('pt-BR')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant={getActionBadgeVariant(item.action)}>
                          {ACTION_LABEL[item.action] ?? humanize(item.action)}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-ink">
                        <div className="flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 text-brand/70" />
                          <span>{ENTITY_LABEL[item.entity] ?? humanize(item.entity)}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-ink-2">
                        <div className="flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-ink-2/60" />
                          <span>
                            {item.actorName ??
                              (item.actorId ? 'Usuário registrado' : 'Sistema / Job')}
                          </span>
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
