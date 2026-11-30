import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { LucideIcon } from 'lucide-react';
import * as Icons from 'lucide-react';
import type { StudioNode } from '../../../lib/studio/types.js';

export type UnifiedNodeProps = NodeProps<StudioNode> & {
  iconName: string;
  colorClass: string;
  headerTitle: string;
  inputs?: number;
  outputs?: number;
};

export function UnifiedNode({
  data,
  iconName,
  colorClass,
  headerTitle,
  inputs = 1,
  outputs = 1,
  selected,
}: UnifiedNodeProps) {
  const Icon = Icons[iconName as keyof typeof Icons] as LucideIcon;
  const isInvalid = data.validation?.isValid === false;
  const lifecycle = data.lifecycleState || 'Ready';

  // Determine active visual glow or status borders based on lifecycle
  let lifecycleBorderGlow = 'border-line hover:border-line';
  if (selected) {
    lifecycleBorderGlow =
      'ring-2 ring-iris border-iris/30 shadow-[0_0_15px_rgba(99,102,241,0.3)]';
  } else if (isInvalid) {
    lifecycleBorderGlow =
      'border-critical/30 ring-1 ring-critical shadow-[0_0_15px_rgba(239,68,68,0.3)]';
  } else if (lifecycle === 'Executing') {
    lifecycleBorderGlow =
      'ring-2 ring-iris border-iris/30 shadow-[0_0_20px_rgba(168,85,247,0.4)] animate-pulse';
  } else if (lifecycle === 'Completed') {
    lifecycleBorderGlow =
      'border-ok/30 ring-1 ring-ok/50 shadow-[0_0_10px_rgba(16,185,129,0.2)]';
  } else if (lifecycle === 'Failed') {
    lifecycleBorderGlow =
      'border-critical/30 ring-2 ring-critical/50 shadow-[0_0_15px_rgba(239,68,68,0.3)]';
  }

  // Lifecycle badges colors
  const badgeStyles: Record<string, string> = {
    Created: 'bg-surface-subtle/10 text-ink-2 border-line-strong',
    Initialized: 'bg-brand/10 text-brand-ink dark:text-brand border-brand/30',
    Configured: 'bg-ok/10 text-ok-active border-ok/30',
    Validated: 'bg-ok/10 text-ok-active border-ok/30',
    Ready: 'bg-surface-subtle/10 text-ink-2 border-line-strong',
    Executing:
      'bg-iris/20 text-iris-active border-iris/30 animate-pulse shadow-[0_0_10px_rgba(168,85,247,0.3)]',
    Completed: 'bg-ok/10 text-ok-active border-ok/30',
    Failed: 'bg-critical/10 text-critical-active border-critical/30 shadow-[0_0_10px_rgba(239,68,68,0.2)]',
    Retry: 'bg-warning/10 text-warning-active border-warning/30 animate-pulse',
    Archived: 'bg-surface-subtle/10 text-ink-2 border-line-strong',
  };

  return (
    <div
      className={`
      relative min-w-[280px] bg-neon-card/90 backdrop-blur-md rounded-xl shadow-lg transition-all duration-200
      ${lifecycleBorderGlow}
    `}
    >
      {/* Handles - Inputs */}
      {Array.from({ length: inputs }).map((_, i) => (
        <Handle
          key={`in-${i}`}
          type="target"
          position={Position.Left}
          id={`in-${i}`}
          className="w-3 h-3 border-2 border-neon-card bg-surface-subtle hover:bg-iris hover:scale-125 transition-transform"
          style={{ top: inputs > 1 ? `${(100 / (inputs + 1)) * (i + 1)}%` : '50%' }}
        />
      ))}

      {/* Header */}
      <div
        className={`flex items-center gap-3 p-3 border-b border-line rounded-t-xl ${colorClass.replace('100', '500/10')} bg-opacity-20`}
      >
        <div
          className={`p-1.5 rounded-lg bg-obsidian shadow-sm ${colorClass.replace('bg-', 'text-').replace('100', '400')} border border-line`}
        >
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-bold tracking-wider text-ink-2 uppercase">
              {headerTitle}
            </h3>
            {/* Real-time Lifecycle State Tag */}
            <span
              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${badgeStyles[lifecycle] || 'bg-surface-subtle/10 text-ink-2 border-line-strong'}`}
            >
              {lifecycle}
            </span>
          </div>
          <p className="text-sm font-bold text-ink mt-0.5">{data.label}</p>
        </div>
        {data.validation?.errors && data.validation.errors.length > 0 && (
          <div
            className="w-2 h-2 rounded-full bg-critical shrink-0 shadow-[0_0_8px_rgba(239,68,68,0.5)] animate-pulse"
            title={data.validation.errors[0]}
          />
        )}
      </div>

      {/* Body Placeholder */}
      <div className="p-4 space-y-2 text-sm text-ink-2">
        {Object.entries(data.config || {})
          .slice(0, 3)
          .map(([key, value]) => (
            <div
              key={key}
              className="flex items-center justify-between bg-surface p-1.5 rounded border border-line"
            >
              <span className="capitalize text-xs font-medium">{key}</span>
              <span className="font-mono text-[10px] font-bold text-ink truncate max-w-[120px]">
                {String(value)}
              </span>
            </div>
          ))}
        {(!data.config || Object.keys(data.config).length === 0) && (
          <div className="text-xs italic text-ink-2">Configure parameters...</div>
        )}
      </div>

      {/* Footer Metrics (Optional) */}
      {data.metrics && (
        <div className="flex items-center justify-between px-4 py-2 border-t border-line bg-obsidian rounded-b-xl text-[10px] font-mono text-ink-2">
          <span>{(data.metrics.invocations ?? 0).toLocaleString()} runs</span>
          <span>{data.metrics.latencyMs}ms</span>
        </div>
      )}

      {/* Handles - Outputs */}
      {Array.from({ length: outputs }).map((_, i) => (
        <Handle
          key={`out-${i}`}
          type="source"
          position={Position.Right}
          id={`out-${i}`}
          className="w-3 h-3 border-2 border-neon-card bg-iris hover:bg-iris hover:scale-125 transition-transform"
          style={{ top: outputs > 1 ? `${(100 / (outputs + 1)) * (i + 1)}%` : '50%' }}
        />
      ))}
    </div>
  );
}
