/**
 * AIContextPopover — popover contextual de IA usando @floating-ui/react
 *
 * Exibe insights rápidos de IA ao focar num campo/elemento ligado a um registro
 * (empresa, contato, deal). Resolve o gap mapeado no AIDockWidget: a IA não sabia
 * qual registro estava aberto — este componente entrega o contexto diretamente
 * no ponto de interação.
 *
 * Uso:
 *   <AIContextPopover entityType="company" entityId={company.id} entityName={company.tradeName}>
 *     <button type="button">Ver insights</button>
 *   </AIContextPopover>
 */

import {
  arrow,
  autoUpdate,
  FloatingArrow,
  FloatingFocusManager,
  FloatingPortal,
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from '@floating-ui/react';
import { Bot, Loader2, Sparkles, X } from 'lucide-react';
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from 'react';
import { api } from '../../lib/api.js';
import { OPEN_AI_CHAT_EVENT } from '../../lib/paletteIntent.js';

type EntityType = 'company' | 'contact' | 'deal';

interface AIContextPopoverProps {
  entityType: EntityType;
  entityId: string;
  entityName: string;
  children: ReactNode;
}

interface AIInsight {
  summary: string;
  nextAction?: string;
  risk?: string;
}

const ENTITY_LABELS: Record<EntityType, string> = {
  company: 'Empresa',
  contact: 'Decisor',
  deal: 'Negócio',
};

export function AIContextPopover({
  entityType,
  entityId,
  entityName,
  children,
}: AIContextPopoverProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [insight, setInsight] = useState<AIInsight | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const arrowRef = useRef(null);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ fallbackAxisSideDirection: 'start' }),
      shift({ padding: 8 }),
      arrow({ element: arrowRef }),
    ],
  });

  const click = useClick(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: 'dialog' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);
  const closeRef = useRef<HTMLButtonElement>(null);

  const loadInsight = useCallback(async () => {
    if (insight || loading) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<AIInsight>(
        `/api/ai/context-insight?entityType=${entityType}&entityId=${entityId}`,
      );
      setInsight(data);
    } catch {
      setError('Não foi possível carregar o insight. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId, insight, loading]);

  // Carrega insights ao abrir pela primeira vez (useClick/useDismiss passam por aqui)
  const handleOpenChange = useCallback(
    (open: boolean) => {
      setIsOpen(open);
      if (open) void loadInsight();
    },
    [loadInsight],
  );

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: handleOpenChange,
    placement: 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ fallbackAxisSideDirection: 'start' }),
      shift({ padding: 8 }),
      arrow({ element: arrowRef }),
    ],
  });

  const click = useClick(context);
  const dismiss = useDismiss(context);
  // role=dialog: aria-haspopup/aria-expanded/aria-controls no trigger, role/id no popover
  const role = useRole(context, { role: 'dialog' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);

  // Trigger é o próprio filho (semântica preservada, ex.: <button>); filho
  // não-elemento ganha um botão real. Nada de span clicável sem semântica.
  const trigger = isValidElement(children) ? (
    cloneElement(children as ReactElement<Record<string, unknown>>, {
      ...getReferenceProps((children as ReactElement<Record<string, unknown>>).props),
      ref: refs.setReference,
    })
  ) : (
    <button
      type="button"
      ref={refs.setReference}
      {...getReferenceProps()}
      className="inline-flex cursor-pointer"
    >
      {children}
    </button>
  );

  return (
    <>
      {trigger}

      {/* Popover via portal */}
      {isOpen && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} initialFocus={-1}>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              {...getFloatingProps()}
              className="z-[200] w-72 overflow-hidden rounded-card border border-line bg-surface shadow-card"
              role="dialog"
              aria-label={`Insight de IA — ${ENTITY_LABELS[entityType]} ${entityName}`}
            >
              <FloatingArrow ref={arrowRef} context={context} className="fill-surface" />
          {/* Foco entra no popover ao abrir e retorna ao trigger ao fechar */}
          <FloatingFocusManager context={context} modal={false} initialFocus={closeRef}>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            className="z-[200] w-72 overflow-hidden rounded-card border border-line bg-surface shadow-card"
            role="dialog"
            aria-label={`Insight de IA — ${ENTITY_LABELS[entityType]} ${entityName}`}
          >
            <FloatingArrow ref={arrowRef} context={context} className="fill-surface" />

              {/* Header */}
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <span className="flex items-center gap-2 text-[13px] font-semibold tracking-[-0.011em] text-ink">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-[color:color-mix(in_srgb,var(--iris)_16%,var(--surface))] text-[color:var(--iris)]">
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </span>
                  {ENTITY_LABELS[entityType]}
                </span>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Fechar insight"
                  className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
                {ENTITY_LABELS[entityType]}
              </span>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar insight"
                className="grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                className="grid h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

              {/* Corpo */}
              <div className="p-4 space-y-3">
                <p className="text-xs font-semibold text-ink-2 truncate">{entityName}</p>

                {loading && (
                  <div className="flex items-center gap-2 py-4 text-ink-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span className="text-sm">Analisando com IA…</span>
              {loading && (
                <div role="status" className="flex items-center gap-2 py-4 text-ink-2">
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  <span className="text-sm">Analisando com IA…</span>
                </div>
              )}

              {error && (
                <p className="rounded-card border border-line bg-[color:color-mix(in_srgb,var(--critical)_9%,var(--surface))] px-3 py-2 text-xs text-ink">
                  {error}
                </p>
              )}

              {insight && !loading && (
                <div className="space-y-2.5">
                  <div>
                    <p className="mb-1 text-[11px] font-medium tracking-[0.08em] text-ink-2">
                      Resumo
                    </p>
                    <p className="text-sm text-ink leading-relaxed">{insight.summary}</p>
                  </div>
                )}

                {error && (
                  <p className="rounded-card border border-line bg-[color:color-mix(in_srgb,var(--critical)_9%,var(--surface))] px-3 py-2 text-xs text-ink">
                    {error}
                  </p>
                )}

                {insight && !loading && (
                  <div className="space-y-2.5">
                    <div>
                      <p className="mb-1 text-[11px] font-medium tracking-[0.08em] text-ink-2">
                        Resumo
                      </p>
                      <p className="text-sm text-ink leading-relaxed">{insight.summary}</p>
                    </div>

                    {insight.nextAction && (
                      <div className="rounded-card bg-[color:color-mix(in_srgb,var(--brand)_8%,var(--surface))] px-3 py-2">
                        <p className="mb-0.5 text-[11px] font-medium tracking-[0.08em] text-ink-2">
                          Próxima Ação Recomendada
                        </p>
                        <p className="text-xs text-ink">{insight.nextAction}</p>
                      </div>
                    )}

                    {insight.risk && (
                      <div className="rounded-card bg-[color:color-mix(in_srgb,var(--warn)_12%,var(--surface))] px-3 py-2">
                        <p className="mb-0.5 text-[11px] font-medium tracking-[0.08em] text-ink-2">
                          Risco
                        </p>
                        <p className="text-xs text-ink">{insight.risk}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer — botão para abrir o copiloto completo */}
              <div className="border-t border-line px-4 py-3">
                <button
                  type="button"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand/10 px-3 py-2 text-xs font-semibold text-brand-ink dark:text-brand transition-colors hover:bg-brand/20"
                  onClick={() => {
                    setIsOpen(false);
                    window.dispatchEvent(new Event(OPEN_AI_CHAT_EVENT));
                  }}
                >
                  <Bot className="h-3.5 w-3.5" />
                  Abrir copiloto completo
                </button>
              </div>
            </div>
          </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
