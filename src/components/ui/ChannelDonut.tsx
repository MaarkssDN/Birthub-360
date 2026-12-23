import { SoundFX } from '../../lib/soundEffects.js';

/* Generalizado a partir de `ChannelDonut` com estética de visualização de dados 2026. */
export interface ChannelDonutProps {
  data: Record<string, number>;
  /** Cor por rótulo (token CSS, ex. `var(--brand)`) — sem entrada usa `var(--ink-2)`. */
  colorMap?: Record<string, string>;
  totalLabel?: string;
  formatLabel?: (label: string) => string;
  /** Mostrado no lugar da lista quando `data` não tem nenhuma entrada com valor > 0. */
  emptyLabel?: string;
  soundHover?: boolean;
}

export function ChannelDonut({
  data,
  colorMap = {},
  totalLabel = 'total',
  formatLabel = (label) => label,
  emptyLabel = 'Sem dados neste período.',
  soundHover = false,
}: ChannelDonutProps) {
  const total = Object.values(data).reduce((a, b) => a + b, 0);
  const sorted = Object.entries(data)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1]);
  let acc = 0;
  const stops = sorted
    .map(([label, value]) => {
      const from = (acc / total) * 100;
      acc += value;
      const to = (acc / total) * 100;
      return `${colorMap[label] ?? 'var(--ink-2)'} ${from}% ${to}%`;
    })
    .join(', ');

  const ringBackground = sorted.length > 0 ? `conic-gradient(${stops})` : 'var(--surface-2)';
  const distribution = sorted
    .map(
      ([label, value]) =>
        `${formatLabel(label)}: ${value} (${Math.round((value / total) * 1000) / 10}%)`,
    )
    .join(', ');

  return (
    <div className="flex flex-wrap items-center gap-6">
      <div
        role="img"
        aria-label={`${total} ${totalLabel}`}
        className="relative h-32 w-32 shrink-0 rounded-full shadow-[0_4px_20px_rgba(0,0,0,0.15)] transition-transform duration-300 motion-safe:hover:scale-105"
        aria-label={
          distribution ? `${total} ${totalLabel}. ${distribution}` : `${total} ${totalLabel}`
        }
        className="relative h-32 w-32 shrink-0 rounded-full shadow-card motion-safe:transition-transform motion-safe:duration-300 motion-safe:hover:scale-105"
        style={{ background: ringBackground }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-[16%] flex flex-col items-center justify-center rounded-full bg-surface-elevated/95 shadow-inner ring-1 ring-line backdrop-blur-md"
        >
          <span className="font-mono text-2xl font-black tabular-nums text-ink">{total}</span>
          <span className="text-xs font-extrabold uppercase tracking-widest text-brand">
            {totalLabel}
          </span>
        </div>
      </div>
      {sorted.length === 0 ? (
        <p className="min-w-56 flex-1 text-xs text-ink-2">{emptyLabel}</p>
      ) : (
        <ul className="min-w-56 flex-1 space-y-2">
          {sorted.map(([label, value]) => {
            const pct = Math.round((value / total) * 1000) / 10;
            return (
              <li
                key={label}
                onMouseEnter={() => {
                  if (soundHover) SoundFX.play('hover');
                }}
                className="group grid grid-cols-[10px_1fr_auto] items-center gap-3 p-1.5 rounded-lg motion-safe:transition-colors hover:bg-surface-elevated/60"
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full shadow-xs transition-transform duration-200 motion-safe:group-hover:scale-125"
                  className="h-2.5 w-2.5 rounded-full shadow-xs motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:scale-125"
                  style={{ background: colorMap[label] ?? 'var(--ink-2)' }}
                />
                <span className="truncate text-xs font-bold text-ink group-hover:text-brand motion-safe:transition-colors">
                  {formatLabel(label)}
                </span>
                <span className="text-right font-mono text-xs font-semibold tabular-nums text-ink-2 group-hover:text-ink">
                  {value}{' '}
                  <span className="text-xs text-brand font-bold bg-brand/10 px-1.5 py-0.5 rounded-full border border-brand/20 ml-1">
                    {pct}%
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
