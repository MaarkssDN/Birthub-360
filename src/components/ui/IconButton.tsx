import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { SoundFX } from '../../lib/soundEffects.js';
import { cn } from '../../lib/utils.js';
import { Magnetic } from './Magnetic.js';

const iconButtonVariants = cva(
  'inline-flex items-center justify-center rounded-full pointer-coarse:min-h-11 pointer-coarse:min-w-11 motion-safe:transition-colors motion-safe:duration-200 motion-safe:ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'border border-line bg-surface text-ink shadow-sm hover:border-line-strong hover:bg-surface-interactive',
        outline:
          'border border-line bg-transparent text-ink hover:border-line-strong hover:bg-surface-interactive',
        vancouver:
          'border border-[color:var(--brand-text)] bg-transparent text-primary hover:bg-[color:color-mix(in_srgb,var(--brand)_8%,transparent)]',
        brand: 'bg-brand text-on-brand shadow-sm hover:bg-brand-active',
        ghost:
          'bg-transparent text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink',
      },
      size: {
        // Alvo mínimo de 44px (WCAG 2.5.8) em todos os tamanhos;
        // a escala visual interna segue diferenciada pelo tamanho do texto/ícone.
        sm: 'h-11 w-11 text-xs',
        default: 'h-11 w-11 text-sm',
        md: 'h-11 w-11 text-base',
        lg: 'h-12 w-12 text-lg',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof iconButtonVariants> {
  magnetic?: boolean;
  soundClick?: boolean;
  // Obrigatório: botão só de ícone sem nome acessível é inutilizável por
  // leitor de tela (FIX-DESIGN-SYSTEM-2-20261215).
  'aria-label': string;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    { className, variant, size, magnetic = false, soundClick = false, onClick, children, ...props },
    ref,
  ) => {
    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (soundClick) {
        SoundFX.play('click');
      }
      onClick?.(e);
    };

    const element = (
      <button
        ref={ref}
        type="button"
        className={cn(iconButtonVariants({ variant, size }), className)}
        onClick={handleClick}
        {...props}
      >
        {children}
      </button>
    );

    if (magnetic) {
      return <Magnetic maxDisplacement={4}>{element}</Magnetic>;
    }

    return element;
  },
);

IconButton.displayName = 'IconButton';
