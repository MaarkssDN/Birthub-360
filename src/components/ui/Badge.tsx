import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../../lib/utils.js';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-[-0.011em] text-ink',
  {
    variants: {
      variant: {
        default: 'aurora-glass-subtle border-line bg-surface-2',
        secondary: 'aurora-glass-subtle border-line bg-surface',
        destructive: 'border-[color:color-mix(in_srgb,var(--critical)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--critical)_10%,var(--surface))] text-[color:color-mix(in_srgb,var(--critical)_55%,var(--ink))]',
        danger: 'border-[color:color-mix(in_srgb,var(--critical)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--critical)_10%,var(--surface))] text-[color:color-mix(in_srgb,var(--critical)_55%,var(--ink))]',
        outline: 'border-line bg-transparent',
        success: 'border-[color:color-mix(in_srgb,var(--ok)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--ok)_10%,var(--surface))] text-[color:color-mix(in_srgb,var(--ok)_50%,var(--ink))]',
        warning: 'border-[color:color-mix(in_srgb,var(--warn)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--warn)_12%,var(--surface))] text-[color:color-mix(in_srgb,var(--warn)_40%,var(--ink))]',
        info: 'border-[color:color-mix(in_srgb,var(--info)_45%,transparent)] bg-[color:color-mix(in_srgb,var(--info)_9%,var(--surface))] text-[color:color-mix(in_srgb,var(--info)_55%,var(--ink))]',
        holographic: 'border-line bg-surface-2',
        neon: 'border-line bg-surface-2',
        gradient: 'border-transparent bg-brand text-on-brand',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

function Badge({ className, variant, dot, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </div>
  );
}

export { Badge, badgeVariants };
