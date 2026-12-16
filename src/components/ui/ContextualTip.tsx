import { ChevronRight, Lightbulb, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useId, useRef, useState } from 'react';

interface ContextualTipProps {
  id: string;
  title: string;
  description: string;
  badgeText?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const ContextualTip: React.FC<ContextualTipProps> = ({
  id: _id,
  title,
  description,
  badgeText = '💡 Dica da IA do Hub',
  actionLabel,
  onAction,
  className = '',
}) => {
  const [dismissed, setDismissed] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const contentId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  // Ao dispensar, o botão focado some do DOM e o foco cairia no body:
  // move p/ o próximo focável fora da dica (ou o anterior, se não houver).
  const dismiss = () => {
    const root = rootRef.current;
    if (root) {
      const focusables = Array.from(
        document.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (el) => !root.contains(el) && !el.hidden && el.getAttribute('aria-hidden') !== 'true',
      );
      const after = focusables.find(
        (el) => root.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      (after ?? focusables[focusables.length - 1])?.focus();
    }
    setDismissed(true);
  };

  if (dismissed) return null;

  return (
    <div
      ref={rootRef}
      className={`relative bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-blue-500/10 border border-amber-500/20 rounded-2xl p-4 backdrop-blur-md shadow-xs transition-colors duration-300 animate-in fade-in slide-in-from-top-2 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0 mt-0.5 animate-pulse">
            <Lightbulb className="w-5 h-5" />
          </div>
          <div className="space-y-1 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full border border-amber-500/30">
                {badgeText}
              </span>
              {/* Dica contextual não é seção: h4 arbitrário pulava
                  níveis conforme a tela hospedeira. Mesmo visual em <p>. */}
              <p className="text-sm font-bold text-title-default flex items-center gap-1">
                {title}
              </p>
            </div>
            {expanded && (
              <section id={contentId} aria-label={`Detalhes: ${title}`}>
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed pt-1">
                  {description}
                </p>
              </section>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="grid min-h-6 min-w-6 place-items-center text-xs text-ink-2 hover:text-amber-400 p-1 rounded-lg hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            title={expanded ? 'Recolher dica' : 'Expandir dica'}
            aria-label={expanded ? 'Recolher dica' : 'Expandir dica'}
            aria-expanded={expanded}
            aria-controls={contentId}
          >
            <ChevronRight
              className={`w-4 h-4 transition-transform duration-300 ${expanded ? 'rotate-90' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="grid min-h-6 min-w-6 place-items-center text-xs text-ink-2 hover:text-red-400 p-1 rounded-lg hover:bg-surface-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            title="Fechar dica"
            aria-label="Fechar dica"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {expanded && actionLabel && onAction && (
        <div className="mt-3 pt-2 border-t border-amber-500/10 flex justify-end">
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 transition-colors bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 rounded-xl border border-amber-500/30 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
};
