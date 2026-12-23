import type React from 'react';
import { cn } from '../../lib/utils.js';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  shimmer?: boolean;
}

export function Skeleton({ className, shimmer = true, ...props }: SkeletonProps) {
  return (
    <div
      // Placeholder decorativo: quem anuncia o carregamento é o container
      // (role="status" + aria-busy). Sobrescrevível via props.
      aria-hidden="true"
      className={cn(
        'aurora-skeleton rounded-md motion-safe:transition-all motion-safe:duration-300',
        'aurora-skeleton rounded-md transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300',
        shimmer
          ? 'bh-skeleton-shimmer relative overflow-hidden before:absolute before:inset-0 before:-translate-x-full motion-safe:before:animate-[shimmer_2s_infinite] before:bg-gradient-to-r before:from-transparent before:via-brand/10 before:to-transparent bg-surface-2'
          : 'motion-safe:animate-pulse bg-surface-2',
        className,
      )}
      // Placeholder puramente visual: quem anuncia o carregamento é a região
      // pai (role="status"/aria-busy). Consumidor pode sobrescrever via props.
      aria-hidden="true"
      {...props}
    />
  );
}

export interface SkeletonVariantProps {
  className?: string;
  /**
   * Nome anunciado enquanto a variante composta carrega. Use um rótulo
   * específico do conteúdo (ex.: "Carregando histórico de ligações…").
   */
  label?: string;
  /**
   * Use quando um container pai já anuncia o carregamento com
   * role="status"/aria-busy. Nesse caso a variante é apenas visual e não
   * cria outra live region aninhada.
   */
  decorative?: boolean;
  /** Repassado a todos os átomos Skeleton da variante. */
  shimmer?: boolean;
}

function skeletonVariantStatusProps(
  label: string | undefined,
  defaultLabel: string,
  decorative: boolean | undefined,
) {
  if (decorative) {
    return { 'aria-hidden': true } as const;
  }

  return {
    role: 'status',
    'aria-live': 'polite',
    'aria-busy': true,
    'aria-label': label ?? defaultLabel,
  } as const;
}

export function MetricSkeleton({ className, label, decorative, shimmer }: SkeletonVariantProps) {
  return (
    <div
      {...skeletonVariantStatusProps(label, 'Carregando métricas…', decorative)}
      className={cn('rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4', className)}
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-28" shimmer={shimmer} />
        <Skeleton className="h-8 w-8 rounded-lg" shimmer={shimmer} />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-8 w-32" shimmer={shimmer} />
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-12 rounded" shimmer={shimmer} />
          <Skeleton className="h-3 w-20" shimmer={shimmer} />
        </div>
      </div>
    </div>
  );
}

export function CardSkeleton({ className, label, decorative, shimmer }: SkeletonVariantProps) {
  return (
    <div
      {...skeletonVariantStatusProps(label, 'Carregando conteúdo…', decorative)}
      className={cn('rounded-2xl border border-line bg-surface p-6 shadow-sm space-y-4', className)}
    >
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-5 w-40" shimmer={shimmer} />
          <Skeleton className="h-3 w-60" shimmer={shimmer} />
        </div>
        <Skeleton className="h-6 w-16 rounded-full" shimmer={shimmer} />
      </div>
      <div className="space-y-2.5 pt-2">
        <Skeleton className="h-4 w-full" shimmer={shimmer} />
        <Skeleton className="h-4 w-5/6" shimmer={shimmer} />
        <Skeleton className="h-4 w-2/3" shimmer={shimmer} />
      </div>
      <div className="flex items-center justify-between pt-4 border-t border-line">
        <Skeleton className="h-4 w-24" shimmer={shimmer} />
        <Skeleton className="h-8 w-24 rounded-lg" shimmer={shimmer} />
      </div>
    </div>
  );
}

export interface TableSkeletonProps extends SkeletonVariantProps {
  rows?: number;
  cols?: number;
}

export function TableSkeleton({
  rows = 5,
  cols = 4,
  className,
  label,
  decorative,
  shimmer,
}: TableSkeletonProps) {
  return (
    <div
      {...skeletonVariantStatusProps(label, 'Carregando tabela…', decorative)}
      className={cn(
        'w-full rounded-2xl border border-line bg-surface overflow-hidden shadow-sm',
        className,
      )}
    >
      <div className="flex items-center gap-4 px-4 py-3 border-b border-line bg-surface-2/60">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={`th-${i}`} className="h-3.5 flex-1" shimmer={shimmer} />
        ))}
      </div>
      <div className="divide-y divide-line">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={`tr-${r}`} className="flex items-center gap-4 px-4 py-3.5">
            {Array.from({ length: cols }).map((_, c) => (
              <Skeleton
                key={`td-${r}-${c}`}
                className={cn('h-4 flex-1', c === 0 && 'w-1/3 flex-none')}
                shimmer={shimmer}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export interface ListSkeletonProps extends SkeletonVariantProps {
  items?: number;
}

export function ListSkeleton({
  items = 4,
  className,
  label,
  decorative,
  shimmer,
}: ListSkeletonProps) {
  return (
    <div
      {...skeletonVariantStatusProps(label, 'Carregando lista…', decorative)}
      className={cn('space-y-2.5 w-full', className)}
    >
      {Array.from({ length: items }).map((_, i) => (
        <div
          key={`list-item-${i}`}
          className="flex items-center justify-between p-3.5 rounded-2xl border border-line bg-surface"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-full shrink-0" shimmer={shimmer} />
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-36" shimmer={shimmer} />
              <Skeleton className="h-2.5 w-24" shimmer={shimmer} />
            </div>
          </div>
          <Skeleton className="h-6 w-16 rounded-md" shimmer={shimmer} />
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton({ className, label, decorative, shimmer }: SkeletonVariantProps) {
  return (
    <div
      {...skeletonVariantStatusProps(label, 'Carregando gráfico…', decorative)}
      className={cn('rounded-2xl border border-line bg-surface p-6 shadow-sm space-y-6', className)}
    >
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-5 w-44" shimmer={shimmer} />
          <Skeleton className="h-3 w-28" shimmer={shimmer} />
        </div>
        <Skeleton className="h-7 w-20 rounded-lg" shimmer={shimmer} />
      </div>
      <div className="h-56 w-full flex items-end gap-3 pt-6">
        {[40, 75, 55, 90, 65, 80, 45, 95, 70, 85, 60, 100].map((h, i) => (
          <Skeleton
            key={`bar-${i}`}
            className="flex-1 rounded-t-md"
            shimmer={shimmer}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
    </div>
  );
}
