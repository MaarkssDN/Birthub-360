import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

// Design System unificado: variantes semânticas espelham o Badge V1
// (tints via color-mix sobre --surface, texto --ink; default usa ouro canônico
// --brand com par de texto seguro --brand-ink/--brand). API inalterada.
// span (não div): badge é phrasing content e pode viver dentro de <p>,
// headings e botões sem violar o content model do HTML.
const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
  {
    variants: {
      variant: {
        default:
          'border-[color:color-mix(in_srgb,var(--brand)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--brand)_10%,var(--surface))] text-brand-ink dark:text-brand',
        secondary: 'aurora-glass-subtle border-line bg-surface text-ink',
        destructive:
          'border-line bg-[color:color-mix(in_srgb,var(--critical)_10%,var(--surface))] text-ink',
        outline: 'border-line text-ink',
        success: 'border-line bg-[color:color-mix(in_srgb,var(--ok)_10%,var(--surface))] text-ink',
        warning:
          'border-line bg-[color:color-mix(in_srgb,var(--warn)_12%,var(--surface))] text-ink',
        info: 'border-line bg-[color:color-mix(in_srgb,var(--info)_9%,var(--surface))] text-ink',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
