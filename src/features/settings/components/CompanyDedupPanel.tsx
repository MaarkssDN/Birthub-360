import { Building2, GitMerge, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { Badge } from '../../../components/ui/Badge.js';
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
import { type DedupPanelCompanyGroup, normalizeCompanyDedupGroups } from './dedupPanelCopy.js';

// Item 13 (Inteligência de Dados & Enriquecimento) — mesmo padrão de LeadDedupPanel.tsx: vive em
// settings/components/ porque é o único consumidor de /api/companies/dedup/** via HTTP, nunca
// importa nada de src/features/crm/** diretamente (no-cross-feature-imports).

export function CompanyDedupPanel() {
  const [groups, setGroups] = useState<DedupPanelCompanyGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<{ groups: DedupPanelCompanyGroup[] }>(
        '/api/companies/dedup/preview',
      );
      setGroups(normalizeCompanyDedupGroups(result.groups));
    } catch (err: any) {
      clientLogger.error({ err }, 'Erro ao carregar preview de deduplicação de empresas');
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
      // FIX-CODIGO-6-20261215 (porte #1127): confirma exatamente os grupos exibidos
      // no preview (normalizeCompanyDedupGroups da main preservado) — grupo que
      // mudou desde a leitura é pulado pelo servidor, nunca mesclado às cegas.
      // B2 (G4 #1445): em lotes de até 500 grupos, o teto de payload do
      // controller — o preview Company não tem teto de exibição e enviar tudo
      // num payload só quebrava tenant com >500 grupos (400). Mesmo padrão do
      // LeadDedupPanel. O teto de rodada do servidor (default 100/lote) volta
      // em groupsRemaining por lote; a soma reporta o restante exato.
      const confirmedGroups = groups.map((g) => ({
        survivorId: g.survivorId,
        duplicateIds: g.duplicateIds,
      }));
      let merged = 0;
      let skipped = 0;
      let remaining = 0;
      for (let i = 0; i < confirmedGroups.length; i += 500) {
        const result = await api.post<{
          merged: number;
          groups: number;
          groupsSkippedStale?: number;
          groupsRemaining?: number;
        }>('/api/companies/dedup/merge', { groups: confirmedGroups.slice(i, i + 500) });
        merged += result.merged;
        skipped += result.groupsSkippedStale ?? 0;
        remaining += result.groupsRemaining ?? 0;
      }
      toast.success(
        `${merged} empresa(s) duplicada(s) mesclada(s) com sucesso.` +
          (skipped > 0 ? ` ${skipped} grupo(s) alterado(s) desde o preview foram pulados.` : '') +
          (remaining > 0
            ? ` ${remaining} grupo(s) restantes — execute de novo para continuar.`
            : ''),
      );
      await loadPreview();
    } catch (err: any) {
      clientLogger.error({ err }, 'Erro ao mesclar empresas duplicadas');
      toast.error(err instanceof Error ? err.message : 'Erro ao mesclar empresas duplicadas.');
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-title-amber">
            <GitMerge className="w-5 h-5 text-brand" /> Deduplicação de Empresas
          </CardTitle>
          <CardDescription>
            Empresas com o mesmo CNPJ (dado legado) ou o mesmo nome fantasia sem CNPJ cadastrado
            (comum em importação do Bitrix24). A empresa com enriquecimento mais completo é mantida;
            contatos, negócios, notas, anexos, documentos comerciais e histórico de enriquecimento
            das demais são reatribuídos a ela antes de serem removidas (soft-delete, recuperável via
            auditoria).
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
                'Quando houver empresas duplicadas por CNPJ ou nome fantasia, elas aparecerão aqui para revisão antes da mesclagem.',
            }}
            loadingSkeleton={
              <LoadingState
                variant="skeleton"
                label="Carregando duplicados de empresas…"
                skeleton={<ListSkeleton items={3} />}
              />
            }
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-ink flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-ink-2" />
                  {groups.length} grupo(s) · {totalDuplicates} empresa(s) a mesclar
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
                    {merging ? 'Mesclando…' : `Mesclar ${totalDuplicates} empresa(s)`}
                  </Button>
                </div>
              </div>

              <div className="space-y-3">
                {groups.map((group) => (
                  <div
                    key={`${group.matchedBy}:${group.key}`}
                    className="p-4 bg-surface-2/40 rounded-2xl border border-line space-y-2"
                  >
                    <p className="text-[10px] font-semibold text-ink-2 uppercase tracking-wide">
                      Casado por{' '}
                      {group.matchedBy === 'cnpj'
                        ? 'CNPJ'
                        : group.matchedBy === 'mixed'
                          ? 'CNPJ + nome fantasia'
                          : 'nome fantasia'}
                    </p>
                    {group.companies.map((company) => (
                      <div
                        key={company.id}
                        className={`flex items-center justify-between gap-3 text-xs p-2 rounded-lg ${
                          company.id === group.survivorId
                            ? 'bg-success/10 border border-success/20'
                            : 'text-ink-2'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">
                            {company.tradeName || company.legalName}
                            {company.id === group.survivorId && (
                              <span className="ml-2 text-[10px] font-bold text-success-active dark:text-success uppercase">
                                Sobrevivente
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-ink-2">
                            {company.cnpj || 'sem CNPJ'} ·{' '}
                            {new Date(company.createdAt).toLocaleDateString('pt-BR')}
                          </p>
                        </div>
                        <Badge
                          variant={
                            company.enrichmentStatus === 'Enriquecido' ? 'success' : 'default'
                          }
                          className="shrink-0"
                        >
                          {company.enrichmentStatus}
                        </Badge>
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
