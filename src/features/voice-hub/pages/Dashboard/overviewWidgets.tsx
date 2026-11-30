// Presentational subcomponents extracted from Dashboard/Overview.tsx
// (TAREFA-SANEAMENTO-008 / BT360-DT-0063). No data fetching lives here — every component is a
// pure function of its props so the page shell stays thin and each widget is individually
// reviewable/testable.
import { AlertTriangle } from 'lucide-react';
import { Card, Skeleton, Tooltip } from '../../components/design-system/index.js';
import type { FetchStatus } from './overviewMetrics.js';

// A KPI card driven by real fetch status — never renders a placeholder number as
// if it were live data. Shows a skeleton while loading, an inline retry affordance on error, and
// the real computed value (or an explicit "—" + caption) once ready.
export interface RealStatCardProps {
  title: string;
  status: FetchStatus;
  value: string;
  caption: string;
  tooltip: string;
  onClick?: () => void;
}

export function RealStatCard({
  title,
  status,
  value,
  caption,
  tooltip,
  onClick,
}: RealStatCardProps) {
  return (
    <Tooltip text={tooltip}>
      <Card
        className={`p-4 hoverable space-y-2 relative overflow-hidden flex flex-col justify-between h-full group ${onClick ? 'cursor-pointer' : ''}`}
        onClick={onClick}
      >
        <div className="space-y-1 text-left">
          <p className="text-[10px] font-bold text-ink-2 uppercase tracking-wider">{title}</p>
          {status === 'loading' ? (
            <Skeleton className="h-7 w-16" />
          ) : status === 'error' ? (
            <p className="text-sm font-bold text-critical-active flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" /> Erro
            </p>
          ) : (
            <p className="text-xl font-bold text-ink-2 dark:text-ink tracking-tight font-sans">
              {value}
            </p>
          )}
        </div>
        <span className="text-[10px] font-semibold text-ink-2">
          {status === 'ready'
            ? caption
            : status === 'error'
              ? 'Tentar novamente ao atualizar a página'
              : ' '}
        </span>
      </Card>
    </Tooltip>
  );
}

// An actionable pending item, computed from real state (not hardcoded copy).
export function PendingAlert({
  title,
  description,
  actionLabel,
  onAction,
  tone = 'red',
}: {
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
  tone?: 'red' | 'amber';
}) {
  const toneClasses =
    tone === 'red'
      ? 'bg-critical/60 dark:bg-critical/20 border-critical/30 dark:border-critical/30 text-critical-active dark:text-critical-active'
      : 'bg-warning/60 dark:bg-warning/20 border-warning/30 dark:border-warning/30 text-warning-active dark:text-warning-active';
  return (
    <div className={`p-3 border rounded-lg text-left ${toneClasses}`}>
      <div className="flex justify-between items-start">
        <p className="text-xs font-bold">{title}</p>
        <button
          type="button"
          onClick={onAction}
          className="text-[10px] font-bold text-brand hover:underline shrink-0 ml-2"
        >
          {actionLabel}
        </button>
      </div>
      <p className="text-[10px] text-ink-2 mt-1">{description}</p>
    </div>
  );
}

// Checklist Item
export interface ChecklistItemProps {
  label: string;
  checked: boolean;
  onChange: () => void;
  onClick: () => void;
}

export function ChecklistItem({ label, checked, onChange, onClick }: ChecklistItemProps) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs p-1.5 hover:bg-surface-subtle dark:hover:bg-surface-2/50 rounded-lg transition-colors">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          className="h-3.5 w-3.5 text-brand rounded border-line-strong focus:ring-brand accent-brand cursor-pointer"
        />
        <button
          type="button"
          onClick={onClick}
          className={`font-semibold hover:text-brand transition-colors text-left ${checked ? 'line-through text-ink-2' : 'text-ink-2 dark:text-ink'}`}
        >
          {label}
        </button>
      </div>
      <button
        type="button"
        onClick={onClick}
        className="text-[10px] font-bold text-ink-2 hover:text-brand transition-colors"
      >
        Ir
      </button>
    </div>
  );
}
