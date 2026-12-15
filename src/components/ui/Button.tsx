import * as React from 'react';
/* eslint-disable react-refresh/only-export-components */

import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';

import { cn } from '../../lib/utils.js';
import { Magnetic } from './Magnetic.js';

const buttonVariants = cva(
  'bh-official-control inline-flex items-center justify-center gap-2 whitespace-nowrap text-[13px] font-semibold tracking-[-0.015em] motion-safe:transition-all motion-safe:duration-[var(--dur-base)] motion-safe:ease-[var(--ease-operational)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-2 disabled:border-transparent active:scale-[0.97]',
  {
    variants: {
      variant: {
        // Padrão canônico L1/L2: bg-brand + text-on-brand (par oficial) +
        // hover brightness(1.1) = --interactive-hover-filter. Halo/profundidade L4.
        default:
          'rounded-2xl bg-brand text-on-brand font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.25),var(--halo-cyan),var(--depth-1)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.25),var(--halo-cyan),var(--depth-2)] hover:brightness-110 border-t border-t-white/30',
        primary:
          'rounded-2xl bg-brand text-on-brand font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.25),var(--halo-cyan),var(--depth-1)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.25),var(--halo-cyan),var(--depth-2)] hover:brightness-110 border-t border-t-white/30',

        // Acento Elétrico Lime/Chartreuse — legado mapeado p/ tokens --neon-lime*
        // (pendência registrada no de-para 07 §9.1: lime não tem equivalente Neon).
        electric:
          'rounded-full bg-[color:var(--neon-lime)] hover:bg-[color:var(--neon-lime-hover)] text-obsidian font-display font-bold shadow-[0_2px_12px_color-mix(in_srgb,var(--neon-lime)_35%,transparent),inset_0_1px_0_rgba(255,255,255,0.6)] hover:shadow-[0_4px_20px_color-mix(in_srgb,var(--neon-lime)_45%,transparent)] hover:scale-[1.02] border border-[color:color-mix(in_srgb,var(--neon-lime)_70%,black)]',
        lime: 'rounded-full bg-[color:var(--neon-lime)] hover:bg-[color:var(--neon-lime-hover)] text-obsidian font-display font-bold shadow-[0_2px_12px_color-mix(in_srgb,var(--neon-lime)_35%,transparent),inset_0_1px_0_rgba(255,255,255,0.6)] hover:shadow-[0_4px_20px_color-mix(in_srgb,var(--neon-lime)_45%,transparent)] hover:scale-[1.02] border border-[color:color-mix(in_srgb,var(--neon-lime)_70%,black)]',

        // Dourado/Âmbar Executivo — gradiente lime → tokens --neon-lime*/hover
        brand:
          'rounded-2xl bg-gradient-to-b from-[color:var(--neon-lime)] to-[color:var(--neon-lime-hover)] text-obsidian font-display font-bold shadow-[0_2px_12px_color-mix(in_srgb,var(--neon-lime)_30%,transparent),inset_0_1px_0_rgba(255,255,255,0.6)] hover:brightness-105 border-t border-t-white/40',

        // Card Superfície / Secundário Flutuante
        secondary:
          'aurora-glass-subtle rounded-2xl border border-[var(--border-input)] bg-surface/90 hover:bg-surface text-ink shadow-[var(--depth-1)] hover:border-line-strong hover:scale-[1.01]',

        tertiary:
          'aurora-glass-subtle rounded-2xl bg-surface text-ink hover:bg-surface-interactive border border-[var(--border-input)] shadow-xs',

        success:
          'rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm border-t border-t-white/20',

        destructive:
          'rounded-2xl bg-gradient-to-b from-rose-600 to-rose-700 text-white shadow-sm border-t border-t-white/20',

        outline:
          'aurora-glass-subtle rounded-2xl border border-[var(--border-input)] bg-transparent text-ink hover:bg-surface hover:border-line-strong',

        ghost: 'rounded-2xl border border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',

        link: 'text-primary underline-offset-4 hover:underline',

        cosmic:
          'rounded-2xl bg-gradient-to-r from-slate-900 via-neon-card to-slate-900 text-white border border-brand/30 shadow-[var(--depth-1),var(--halo-cyan)] hover:border-brand/60 hover:shadow-[var(--depth-2),var(--halo-cyan)]',

        vancouver:
          'aurora-glass-subtle rounded-2xl border border-[var(--border-input)] bg-surface/40 hover:bg-surface/80 text-ink hover:border-brand/40 shadow-xs',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 px-3 text-xs rounded-xl',
        lg: 'h-11 px-6 text-sm rounded-2xl',
        pill: 'h-10 px-6 rounded-full font-display font-bold',
        'pill-sm': 'h-8 px-4 text-xs rounded-full font-medium',
        icon: 'h-9 w-9 p-0 rounded-full',
        'icon-sm': 'h-8 w-8 p-0 rounded-full',
        'icon-lg': 'h-11 w-11 p-0 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  soundClick?: boolean;
  soundHover?: boolean;
  sound?: string;
  shine?: boolean;
  magnetic?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      soundClick = false,
      soundHover = false,
      sound,
      shine = false,
      magnetic = false,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';

    const buttonContent = (
      <Comp
        {...(props as any)}
        className={cn(
          buttonVariants({ variant, size, className }),
          // asChild: o filho (ex.: <a>) não tem disabled nativo — sem isto,
          // um Button asChild disabled voltaria a ser clicável/focável.
          asChild && (loading || disabled) && 'pointer-events-none cursor-not-allowed',
        )}
        ref={ref}
        disabled={loading || disabled}
        aria-disabled={asChild && (loading || disabled) ? true : undefined}
        tabIndex={asChild && (loading || disabled) ? -1 : undefined}
        aria-busy={loading || undefined}
      >
        {asChild ? (
          children
        ) : (
          <>
            {loading && (
              <Loader2 className="mr-2 h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            )}
            {children}
          </>
        )}
      </Comp>
    );

    // Regra da Matriz de Imutabilidade: ações destrutivas nunca recebem atração magnética
    if (magnetic && variant !== 'destructive') {
      return <Magnetic>{buttonContent}</Magnetic>;
    }

    return buttonContent;
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
