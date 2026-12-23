import { Check, Copy, Globe, Link2, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StaleDataIndicator,
} from '../../../components/feedback/index.js';
import { Button } from '../../../components/ui/Button.js';
import { useUIState } from '../../../hooks/use-ui-state.js';
import { useConfirmDialog } from '../../../components/ui/ConfirmDialog.js';
import { Dialog } from '../../../components/ui/Dialog.js';
import { api } from '../../../lib/api.js';
import { toast } from '../../../lib/toast.js';
import {
  cleanCalendarLabel,
  cleanCalendarObservations,
  normalizeBookingLinksSnapshot,
  normalizeBookingSlugInput,
  validateBookingLinkForm,
} from '../calendar.util.js';

interface BookingLink {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  durationMin: number;
  active: boolean;
  createdAt: string;
}

interface BookingLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Switch acessível mínimo (role="switch") — mesmo padrão já usado em
 *  `src/features/feature-flags/components/FeatureFlagsPanel.tsx` (`FlagSwitch`). Não há um
 *  primitivo `Switch` em `src/components/ui/` hoje; esta é a segunda cópia local do mesmo padrão
 *  visual (não um componente novo — ver design-system/SKILL.md sobre não inventar variante à
 *  toa). Se um terceiro caller aparecer, promover para `src/components/ui/Switch.tsx` passa a
 *  fazer sentido. */
function LinkActiveSwitch({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${checked ? 'bg-brand' : 'bg-surface border border-line'}`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`}
        aria-hidden="true"
      />
    </button>
  );
}

export function BookingLinksModal({ isOpen, onClose }: BookingLinksModalProps) {
  const [links, setLinks] = useState<BookingLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  const [form, setForm] = useState({
    title: 'Demonstração de Telemetria e Rastreamento',
    slug: 'demo-comercial',
    durationMin: 30,
    description:
      'Apresentação prática da central de inteligência, telemetria CAN e redução de custos operacionais.',
  });

  const fetchLinks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<BookingLink[]>('/api/calendar/booking-links');
      // Snapshot legado em variante normalizado na carga (FIX-AGENDA-55).
      setLinks(normalizeBookingLinksSnapshot(res));
    } catch {
      toast.error('Erro ao carregar links de agendamento');
      setLinks(res);
      setHasLoaded(true);
    } catch (err: any) {
      // Erro fica visível na lista (ErrorState/stale), não só em toast
      // passageiro seguido de "nenhum link criado" mascarado.
      setError((err as Error).message || 'Erro ao carregar links de agendamento');
    } finally {
      setLoading(false);
    }
  }, []);

  const uiState = useUIState({
    isLoading: loading && !hasLoaded,
    isFetching: loading,
    isError: Boolean(error),
    hasData: links.length > 0,
    isEmpty: hasLoaded && links.length === 0,
  });

  useEffect(() => {
    if (isOpen) {
      fetchLinks();
    }
  }, [isOpen, fetchLinks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateBookingLinkForm(form);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setCreating(true);
    try {
      await api.post('/api/calendar/booking-links', {
        ...form,
        title: cleanCalendarLabel(form.title),
        slug: normalizeBookingSlugInput(form.slug),
        description: cleanCalendarObservations(form.description),
      });
      toast.success('Link de agendamento criado com sucesso!');
      fetchLinks();
      setForm({
        title: '',
        slug: '',
        durationMin: 30,
        description: '',
      });
    } catch (err: any) {
      toast.error(err instanceof Error ? err.message : 'Falha ao criar link');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (
      !(await confirm({
        title: 'Excluir link de agendamento',
        description: 'Excluir este link de agendamento?',
        confirmLabel: 'Excluir',
        variant: 'danger',
      }))
    )
      return;
    try {
      await api.delete(`/api/calendar/booking-links/${id}`);
      toast.success('Link excluído');
      fetchLinks();
    } catch {
      toast.error('Erro ao excluir link');
    }
  };

  const handleToggleActive = async (link: BookingLink) => {
    setTogglingId(link.id);
    // Optimistic: a lista já reflete o novo estado enquanto a request está em voo, com rollback
    // se falhar — mesmo padrão de feedback imediato usado no toggle de Feature Flags.
    setLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, active: !l.active } : l)));
    try {
      await api.patch(`/api/calendar/booking-links/${link.id}`, { active: !link.active });
      toast.success(link.active ? 'Link desativado' : 'Link reativado');
    } catch (err: any) {
      setLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, active: link.active } : l)));
      toast.error(err instanceof Error ? err.message : 'Erro ao alterar status do link');
    } finally {
      setTogglingId(null);
    }
  };

  const handleCopy = async (slug: string) => {
    const fullUrl = `${window.location.origin}/book/${slug}`;
    try {
      // Sem await, o sucesso era anunciado mesmo quando a cópia falhava
      // (permissão/contexto inseguro) — falso sucesso.
      await navigator.clipboard.writeText(fullUrl);
      setCopiedSlug(slug);
      toast.success('Link público copiado! Envie para o lead no WhatsApp.');
      setTimeout(() => setCopiedSlug(null), 2500);
    } catch {
      toast.error(`Não foi possível copiar. Link: ${fullUrl}`);
    }
  };

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onClose={onClose}
        maxWidth="max-w-2xl"
        title={
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-brand/10 text-brand-ink dark:text-brand border border-brand/20">
              <Link2 className="w-6 h-6" />
            </div>
            <div>
              <span className="block font-extrabold text-lg text-ink">
                Links Públicos de Agendamento
              </span>
              <span className="block text-xs font-normal text-ink-2">
                Páginas de agendamento estilo Calendly integradas diretamente à sua agenda e CRM
              </span>
            </div>
          </div>
        }
        footer={
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-surface border border-line rounded-xl text-xs font-bold text-ink hover:bg-surface-2 transition-colors"
          >
            Fechar
          </button>
        }
      >
        <div className="space-y-6 custom-scrollbar">
          {/* Formulário de Novo Link */}
          <form
            onSubmit={handleCreate}
            className="bg-surface-2/50 p-5 rounded-2xl border border-line space-y-3.5"
          >
            <h4 className="text-xs font-black uppercase text-title-violet flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-brand" /> Criar Novo Link de Agendamento
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="booking-link-title"
                  className="block text-[11px] font-bold text-ink-2 mb-1"
                >
                  Título da Reunião
                </label>
                <input
                  id="booking-link-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  required
                  placeholder="Ex: Call de Alinhamento"
                  className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-xs text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="booking-link-slug"
                  className="block text-[11px] font-bold text-ink-2 mb-1"
                >
                  Link Personalizado (/book/...)
                </label>
                <div className="flex items-center">
                  <span className="text-xs text-ink-2 bg-surface-2 px-2.5 py-2 border border-r-0 border-line rounded-l-xl">
                    /book/
                  </span>
                  <input
                    id="booking-link-slug"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    type="text"
                    value={form.slug}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        slug: normalizeBookingSlugInput(e.target.value),
                      })
                    }
                    required
                    placeholder="reuniao-frota"
                    className="w-full px-3 py-2 bg-surface border border-line rounded-r-xl text-xs text-ink focus:ring-2 focus:ring-brand focus:outline-none font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="booking-link-duration"
                  className="block text-[11px] font-bold text-ink-2 mb-1"
                >
                  Duração (minutos)
                </label>
                <select
                  id="booking-link-duration"
                  value={form.durationMin}
                  onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-xs text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                >
                  <option value={15}>15 minutos</option>
                  <option value={30}>30 minutos</option>
                  <option value={45}>45 minutos</option>
                  <option value={60}>60 minutos (1 hora)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="booking-link-description"
                  className="block text-[11px] font-bold text-ink-2 mb-1"
                >
                  Descrição
                </label>
                <input
                  id="booking-link-description"
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Explicar o objetivo da call"
                  className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-xs text-ink focus:ring-2 focus:ring-brand focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button type="submit" size="sm" loading={creating}>
                {!creating && <Plus className="w-3.5 h-3.5 mr-1.5" />}
                Salvar Link
              </Button>
            </div>
          </form>

          {/* Lista de Links Existentes */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase text-title-violet">Meus Links Ativos</h4>

            {uiState.kind === 'loading' ? (
              <LoadingState label="Carregando links…" className="py-8 flex justify-center" />
            ) : uiState.kind === 'error' ? (
              <ErrorState
                title="Erro ao carregar links de agendamento"
                message={error ?? undefined}
                onRetry={() => void fetchLinks()}
              />
            ) : uiState.kind === 'empty' && !loading ? (
              <EmptyState
                title="Nenhum link de agendamento criado ainda"
                description="Crie seu primeiro link acima!"
                icon={<Link2 className="h-5 w-5" />}
              />
            ) : (
              <>
                {(uiState.kind === 'stale' || (uiState.kind === 'empty' && uiState.isStale)) && (
                  <StaleDataIndicator
                    message="Falha ao atualizar — exibindo os links já carregados."
                    onRefresh={() => void fetchLinks()}
                    isRefreshing={uiState.isRefreshing}
                  />
                )}
                <div className="space-y-2.5">
                  {links.map((link) => (
                    <div
                      key={link.id}
                      className={`p-4 rounded-2xl bg-surface border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm hover:border-brand/40 transition-colors ${
                        link.active ? '' : 'opacity-60'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-xs text-ink truncate">
                            {link.title}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand/10 text-brand-ink dark:text-brand">
                            ⏱️ {link.durationMin} min
                          </span>
                          {!link.active && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-danger/10 text-danger-active dark:text-danger">
                              Inativo
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-ink-2 font-mono flex items-center gap-1">
                          <Globe className="w-3 h-3 text-ink-2" />
                          /book/{link.slug}
                        </p>
                        {link.description && (
                          <p className="text-xs text-ink-2 line-clamp-1">{link.description}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <LinkActiveSwitch
                          checked={link.active}
                          disabled={togglingId === link.id}
                          onChange={() => handleToggleActive(link)}
                          label={
                            link.active
                              ? `Desativar link ${link.title}`
                              : `Reativar link ${link.title}`
                          }
                        />
                        <button
                          type="button"
                          onClick={() => handleCopy(link.slug)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 border ${
                            copiedSlug === link.slug
                              ? 'bg-success text-white border-success-active'
                              : 'bg-surface-2 hover:bg-surface-3 border-line text-ink'
                          }`}
                        >
                          {copiedSlug === link.slug ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedSlug === link.slug ? 'Copiado!' : 'Copiar Link'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(link.id)}
                          className="p-1.5 rounded-xl bg-danger/10 text-danger-active dark:text-danger hover:bg-danger/20 transition-colors"
                          title="Excluir"
                          aria-label={`Excluir link ${link.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </Dialog>
      {dialog}
    </>
  );
}
