import { GitMerge, Loader2, RefreshCw, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { Button } from '../../../components/ui/Button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/Card.js';
import { OperationalStateContainer } from '../../../components/ui/OperationalStateContainer.js';
import { ListSkeleton } from '../../../components/ui/Skeleton.js';
import { api } from '../../../lib/api.js';
import { clientLogger } from '../../../lib/clientLogger.js';
import { toast } from '../../../lib/toast.js';
import {
  type DedupPanelLeadGroup,
  formatDedupAmount,
  normalizeLeadDedupGroups,
} from './dedupPanelCopy.js';

// CRM-002/003 (auditoria de débito técnico): vive em settings/components/, não em
// features/crm/components/, porque é o único consumidor desta rota e consome só
// /api/leads/dedup/** via HTTP — mesmo padrão de MemoryGovernancePanel.tsx (nunca importa nenhum
// módulo de src/features/crm/** diretamente, proibido por no-cross-feature-imports).

export function LeadDedupPanel() {
  const [groups, setGroups] = useState<DedupPanelLeadGroup[]>([]);
  const [groupsRemaining, setGroupsRemaining] = useState(0);
  const [loading, setLoading] = useState(true);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<{ groups: DedupPanelLeadGroup[]; groupsRemaining?: number }>(
        '/api/leads/dedup/preview',
      );
      setGroups(normalizeLeadDedupGroups(result.groups));
      setGroupsRemaining(result.groupsRemaining ?? 0);
    } catch (err: any) {
      clientLogger.error({ err }, 'Erro ao carregar preview de deduplicação de leads');
      setError(err instanceof Error ? err.message : 'Erro ao carregar duplicados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const totalDuplicates = groups.reduce((sum, g) => sum + g.duplicateIds.length, 0);

  const handleMerge = async () => {
    setMerging(true);
    try {
      // Envia exatamente os grupos exibidos no preview: o servidor só mescla o que foi
      // confirmado e pula grupo que mudou desde a prévia (nunca mescla o que não foi
      // visto). Em lotes de até 500 grupos, o teto de payload do controller — o preview
      // pode trazer mais grupos que isso.
      const confirmedGroups = groups.map((group) => ({
        contactId: group.contactId,
        survivorId: group.survivorId,
        duplicateIds: group.duplicateIds,
      }));
      let merged = 0;
      let groupsSkippedStale = 0;
      let remaining = 0;
      for (let i = 0; i < confirmedGroups.length; i += 500) {
        const result = await api.post<{
          merged: number;
          groupsSkippedStale: number;
          groupsRemaining: number;
        }>('/api/leads/dedup/merge', { groups: confirmedGroups.slice(i, i + 500) });
        merged += result.merged;
        groupsSkippedStale += result.groupsSkippedStale;
        remaining += result.groupsRemaining;
      }
      const extras = [
        groupsSkippedStale > 0
          ? `${groupsSkippedStale} grupo(s) alterado(s) desde a prévia foram pulados`
          : null,
        remaining > 0 ? `${remaining} grupo(s) restam para a próxima rodada` : null,
      ].filter(Boolean);
      toast.success(
        `${merged} lead(s) duplicado(s) mesclado(s) com sucesso.` +
          (extras.length > 0 ? ` ${extras.join('; ')}.` : ''),
      );
      await loadPreview();
    } catch (err: any) {
      clientLogger.error({ err }, 'Erro ao mesclar leads duplicados');
      toast.error(err instanceof Error ? err.message : 'Erro ao mesclar leads duplicados.');
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-title-amber">
            <GitMerge className="w-5 h-5 text-brand" /> Deduplicação de Leads
          </CardTitle>
          <CardDescription>
            Leads do mesmo contato acumulados por duplicidade de importação/sincronização. O lead de
            maior valor comercial é mantido; os demais são mesclados nele — notas, atividades,
            histórico de etapas, anexos e todo o restante do histórico comercial são preservados,
            reatribuídos ao sobrevivente antes de os duplicados serem removidos (soft-delete,
            recuperável via auditoria).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <OperationalStateContainer
            state={loading ? 'loading' : error ? 'error' : groups.length === 0 ? 'empty' : 'ready'}
            error={{
              title: 'Não foi possível carregar duplicados',
              message: error ?? undefined,
              onRetry: () => void loadPreview(),
              retryLabel: 'Tentar novamente',
            }}
            empty={{
              title: 'Nenhuma duplicidade encontrada',
              description:
                'Quando houver leads duplicados por contato, eles aparecerão aqui para revisão antes da mesclagem.',
            }}
            loadingSkeleton={
              <LoadingState
                variant="skeleton"
                label="Carregando duplicados de leads…"
                skeleton={<ListSkeleton items={3} />}
              />
            }
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-ink flex items-center gap-2">
                  <Users className="w-4 h-4 text-ink-2" />
                  {groups.length} grupo(s) · {totalDuplicates} lead(s) a mesclar
                  {groupsRemaining > 0
                    ? ` · +${groupsRemaining} grupo(s) além do teto de exibição (mescle e recarregue)`
                    : ''}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadPreview()}
                    disabled={loading}
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Recarregar
                  </Button>
                  <Button size="sm" onClick={handleMerge} disabled={merging}>
                    {merging ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <GitMerge className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {merging ? 'Mesclando…' : `Mesclar ${totalDuplicates} lead(s)`}
                  </Button>
                </div>
              </div>

              <div className="space-y-3">
                {groups.map((group) => (
                  <div
                    key={group.contactId}
                    className="p-4 bg-surface-2/40 rounded-2xl border border-line space-y-2"
                  >
                    {group.leads.map((lead) => (
                      <div
                        key={lead.id}
                        className={`flex items-center justify-between gap-3 text-xs p-2 rounded-lg ${
                          lead.id === group.survivorId
                            ? 'bg-success/10 border border-success/20'
                            : 'text-ink-2'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">
                            {lead.title || 'Negócio sem título'}
                            {lead.id === group.survivorId && (
                              <span className="ml-2 text-[10px] font-bold text-success-active dark:text-success uppercase">
                                Sobrevivente
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-ink-2">
                            {lead.status} · {new Date(lead.createdAt).toLocaleDateString('pt-BR')}
                          </p>
                        </div>
                        <span className="font-bold text-ink shrink-0">
                          {formatDedupAmount(lead.amount, lead.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </OperationalStateContainer>
        </CardContent>
      </Card>
    </div>
  );
}
