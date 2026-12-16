import { ChevronRight, Lightbulb, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useId, useState } from 'react';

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
  badgeText = 'Dica da IA do Hub',
  actionLabel,
  onAction,
  className = '',
}) => {
  const [dismissed, setDismissed] = useState(false);
  const bodyId = useId();
  const [expanded, setExpanded] = useState(true);

  if (dismissed) return null;

  return (
    <div
      className={`relative bg-gradient-to-r from-warn/10 via-brand/10 to-info/10 border border-warn/25 rounded-2xl p-4 backdrop-blur-md shadow-xs motion-safe:transition-colors motion-safe:duration-300 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1">
          <div className="w-9 h-9 rounded-xl bg-warn/20 border border-warn/30 flex items-center justify-center text-warn-active dark:text-warn shrink-0 mt-0.5 motion-safe:animate-pulse">
            <Lightbulb className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider bg-warn/20 text-warn-active dark:text-warn px-2 py-0.5 rounded-full border border-warn/30">
                {badgeText}
              </span>
              <p className="text-sm font-bold text-ink flex items-center gap-1">{title}</p>
            </div>
            {expanded && (
              <p id={bodyId} className="text-xs text-ink-2 leading-relaxed pt-1">
                {description}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="text-xs text-ink-2 hover:text-warn-active dark:hover:text-warn p-1 rounded-lg hover:bg-surface-2 motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            title={expanded ? 'Recolher dica' : 'Expandir dica'}
            aria-label={expanded ? 'Recolher dica' : 'Expandir dica'}
            aria-expanded={expanded}
            aria-controls={bodyId}
          >
            <ChevronRight
              aria-hidden="true"
              className={`w-4 h-4 motion-safe:transition-transform motion-safe:duration-300 ${expanded ? 'rotate-90' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="text-xs text-ink-2 hover:text-critical p-1 rounded-lg hover:bg-surface-2 motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            title="Fechar dica"
            aria-label="Fechar dica"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {expanded && actionLabel && onAction && (
        <div className="mt-3 pt-2 border-t border-warn/15 flex justify-end">
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-warn-active dark:text-warn hover:bg-warn/20 motion-safe:transition-colors bg-warn/10 px-3 py-1.5 rounded-xl border border-warn/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
};
