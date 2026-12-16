import { GitMerge, Loader2, RefreshCw, Undo2, Users, XCircle } from 'lucide-react';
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
import { useConfirmDialog } from '../../../components/ui/ConfirmDialog.js';
import { OperationalStateContainer } from '../../../components/ui/OperationalStateContainer.js';
import { ListSkeleton } from '../../../components/ui/Skeleton.js';
import { api } from '../../../lib/api.js';
import { clientLogger } from '../../../lib/clientLogger.js';
import { toast } from '../../../lib/toast.js';

// Jade 48 fatia 1b passo 5 (painel — Cadu 41): painel unificado de dedup de CONTATO em
// Configurações, ao lado dos painéis de lead/empresa. Consome só /api/contacts/dedup/**
// via HTTP (ADMIN/GESTOR no backend; organização e ator vêm da sessão), nunca importa
// módulo de src/features/crm/** — mesmo padrão de LeadDedupPanel/CompanyDedupPanel.
// A prévia é stateless e sem PII (só ids, tier, motivos e updatedAt): o merge confere
// TOCTOU pelos updatedAt vistos aqui e é idempotente pela chave derivada do planHash,
// então repetir o clique não duplica o efeito. Cada merge gera journal reversível por
// 30 dias; o botão de reverter aparece aqui enquanto a sessão do painel viver.

interface DedupMember {
  id: string;
  updatedAt: string;
  companyId: string;
}

interface DedupGroup {
  memberIds: string[];
  tier: string;
  preselected: boolean;
  suggestedSurvivorId: string;
  reasons: string[];
  planHash: string;
  fingerprint: string;
  strongKeys: string[];
  expiresAt: string;
  members: DedupMember[];
}

interface MergeJournal {
  id: string;
  status: string;
  revertExpiresAt?: string | null;
}

const REASON_LABEL: Record<string, string> = {
  EMAIL: 'mesmo e-mail',
  PHONE_E164: 'mesmo telefone (E.164)',
  DOCUMENT: 'mesmo documento',
  PHONETIC_NAME: 'nome foneticamente igual',
  FUZZY_NAME: 'nome parecido',
};

const shortId = (id: string) => (id.length > 10 ? `${id.slice(0, 8)}…` : id);

export function ContactDedupPanel() {
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [groups, setGroups] = useState<DedupGroup[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyGroup, setBusyGroup] = useState<string | null>(null);
  const [survivorByGroup, setSurvivorByGroup] = useState<Record<string, string>>({});
  const [journals, setJournals] = useState<MergeJournal[]>([]);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<{ groups: DedupGroup[]; truncated: boolean }>(
        '/api/contacts/dedup/preview',
      );
      setGroups(result.groups);
      setTruncated(result.truncated);
      setSurvivorByGroup((prev) => {
        const next = { ...prev };
        for (const group of result.groups) {
          if (!group.memberIds.includes(next[group.fingerprint])) {
            next[group.fingerprint] = group.suggestedSurvivorId;
          }
        }
        return next;
      });
    } catch (err) {
      clientLogger.error({ err }, 'Erro ao carregar preview de deduplicação de contatos');
      setError(err instanceof Error ? err.message : 'Erro ao carregar duplicados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const totalDuplicates = groups.reduce((sum, g) => sum + g.memberIds.length - 1, 0);

  const handleMergeGroup = async (group: DedupGroup) => {
    const survivorId = survivorByGroup[group.fingerprint] ?? group.suggestedSurvivorId;
    const duplicates = group.members.filter((member) => member.id !== survivorId);
    const survivor = group.members.find((member) => member.id === survivorId);
    if (!survivor || duplicates.length === 0) return;
    const confirmed = await confirm({
      title: 'Mesclar contatos duplicados',
      description: `${duplicates.length} contato(s) serão mesclados no sobrevivente ${shortId(survivorId)}. Vínculos (leads, notas, anexos, conversas) são reatribuídos e a mesclagem pode ser revertida por 30 dias.`,
      confirmLabel: 'Mesclar',
    });
    if (!confirmed) return;
    setBusyGroup(group.fingerprint);
    try {
      // Um merge por duplicado (contrato do executor), em sequência: se um falhar
      // (ex.: plano velho/TOCTOU), os já feitos ficam no journal e o restante para —
      // recarregar a prévia mostra o estado real, sem efeito duplicado pela chave
      // idempotente derivada do planHash.
      for (const duplicate of duplicates) {
        const journal = await api.post<MergeJournal>('/api/contacts/dedup/merge', {
          survivorId,
          duplicateId: duplicate.id,
          idempotencyKey: `painel-${group.planHash}-${duplicate.id}`.slice(0, 200),
          expectedUpdatedAt: { survivor: survivor.updatedAt, duplicate: duplicate.updatedAt },
          reasons: group.reasons,
        });
        setJournals((prev) => [journal, ...prev.filter((j) => j.id !== journal.id)]);
      }
      toast.success(`${duplicates.length} contato(s) mesclado(s) com sucesso.`);
      await loadPreview();
    } catch (err) {
      clientLogger.error({ err }, 'Erro ao mesclar contatos duplicados');
      toast.error(
        err instanceof Error
          ? `${err.message} Recarregue a prévia para ver o estado atual.`
          : 'Erro ao mesclar contatos duplicados.',
      );
      await loadPreview();
    } finally {
      setBusyGroup(null);
    }
  };

  const handleIgnoreGroup = async (group: DedupGroup) => {
    setBusyGroup(group.fingerprint);
    try {
      await api.post('/api/contacts/dedup/ignore', {
        memberIds: group.memberIds,
        strongKeys: group.strongKeys,
        reason: 'Ignorado no painel de deduplicação',
      });
      toast.success('Grupo ignorado — não volta para a fila de revisão.');
      await loadPreview();
    } catch (err) {
      clientLogger.error({ err }, 'Erro ao ignorar grupo de contatos duplicados');
      toast.error(err instanceof Error ? err.message : 'Erro ao ignorar o grupo.');
    } finally {
      setBusyGroup(null);
    }
  };

  const handleRevert = async (journal: MergeJournal) => {
    const confirmed = await confirm({
      title: 'Reverter mesclagem',
      description:
        'Os vínculos movidos por esta mesclagem voltam ao contato duplicado. Relações criadas depois da mesclagem permanecem onde estão.',
      confirmLabel: 'Reverter',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      const reverted = await api.post<MergeJournal>(
        `/api/contacts/dedup/journals/${journal.id}/revert`,
      );
      setJournals((prev) => prev.map((j) => (j.id === journal.id ? reverted : j)));
      toast.success('Mesclagem revertida.');
      await loadPreview();
    } catch (err) {
      clientLogger.error({ err }, 'Erro ao reverter mesclagem de contatos');
      toast.error(err instanceof Error ? err.message : 'Erro ao reverter a mesclagem.');
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-title-amber">
            <GitMerge className="w-5 h-5 text-brand" /> Deduplicação de Contatos
          </CardTitle>
          <CardDescription>
            Contatos duplicados por e-mail, telefone, documento ou nome. Revise o grupo, escolha o
            sobrevivente e mescle: vínculos são reatribuídos com journal auditável e reversão por
            30 dias. Grupo que não é duplicidade pode ser ignorado e sai da fila.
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
                'Quando houver contatos duplicados, eles aparecerão aqui para revisão antes da mesclagem.',
            }}
            loadingSkeleton={
              <LoadingState
                variant="skeleton"
                label="Carregando duplicados de contatos…"
                skeleton={<ListSkeleton items={3} />}
              />
            }
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-ink flex items-center gap-2">
                  <Users className="w-4 h-4 text-ink-2" />
                  {groups.length} grupo(s) · {totalDuplicates} contato(s) a mesclar
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadPreview()}
                  disabled={loading}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Recarregar
                </Button>
              </div>
              {truncated && (
                <p className="text-[11px] text-ink-2" role="alert">
                  A varredura atingiu o teto de contatos — podem existir mais duplicidades além
                  dos grupos abaixo.
                </p>
              )}

              <div className="space-y-3">
                {groups.map((group) => {
                  const survivorId =
                    survivorByGroup[group.fingerprint] ?? group.suggestedSurvivorId;
                  const busy = busyGroup === group.fingerprint;
                  return (
                    <div
                      key={group.fingerprint}
                      className="p-4 bg-surface-2/40 rounded-2xl border border-line space-y-3"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-2">
                        <span className="font-bold uppercase">Tier {group.tier}</span>
                        {group.preselected && <span>· pré-selecionado</span>}
                        <span>
                          ·{' '}
                          {group.reasons.map((reason) => REASON_LABEL[reason] ?? reason).join(', ')}
                        </span>
                        <span>
                          · prévia válida até{' '}
                          {new Date(group.expiresAt).toLocaleTimeString('pt-BR')}
                        </span>
                      </div>

                      <fieldset className="space-y-1">
                        <legend className="text-[11px] font-semibold text-ink-2">
                          Contato sobrevivente
                        </legend>
                        {group.members.map((member) => (
                          <label
                            key={member.id}
                            className={`flex items-center gap-3 text-xs p-2 rounded-lg cursor-pointer ${
                              member.id === survivorId
                                ? 'bg-success/10 border border-success/20'
                                : 'text-ink-2'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`survivor-${group.fingerprint}`}
                              checked={member.id === survivorId}
                              onChange={() =>
                                setSurvivorByGroup((prev) => ({
                                  ...prev,
                                  [group.fingerprint]: member.id,
                                }))
                              }
                            />
                            <span className="min-w-0">
                              <span className="font-semibold text-ink">{shortId(member.id)}</span>
                              {member.id === group.suggestedSurvivorId && (
                                <span className="ml-2 text-[10px] font-bold text-success-active dark:text-success uppercase">
                                  Sugerido
                                </span>
                              )}
                              <span className="block text-[10px] text-ink-2">
                                empresa {shortId(member.companyId)} · atualizado em{' '}
                                {new Date(member.updatedAt).toLocaleDateString('pt-BR')}
                              </span>
                            </span>
                          </label>
                        ))}
                      </fieldset>

                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => void handleMergeGroup(group)} disabled={busy}>
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                          ) : (
                            <GitMerge className="w-3.5 h-3.5 mr-1.5" />
                          )}
                          {busy ? 'Mesclando…' : 'Mesclar grupo'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleIgnoreGroup(group)}
                          disabled={busy}
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1.5" /> Ignorar grupo
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </OperationalStateContainer>

          {journals.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-2">
                Mesclagens desta sessão
              </p>
              {journals.map((journal) => (
                <div
                  key={journal.id}
                  className="flex items-center justify-between gap-3 text-xs p-2 rounded-lg border border-line"
                >
                  <span className="text-ink-2">
                    Journal {shortId(journal.id)} · {journal.status}
                    {journal.revertExpiresAt &&
                      ` · reversível até ${new Date(journal.revertExpiresAt).toLocaleDateString('pt-BR')}`}
                  </span>
                  {journal.status === 'EXECUTED' && (
                    <Button variant="outline" size="sm" onClick={() => void handleRevert(journal)}>
                      <Undo2 className="w-3.5 h-3.5 mr-1.5" /> Reverter
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {confirmDialog}
    </div>
  );
}
